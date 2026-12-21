import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import {
  normalizeImportRow,
  parseSpreadsheetBuffer,
  type ColumnMapping,
} from "@/server/modules/imports/parse-file";
import {
  computeRuleBasedLeadScore,
} from "@/server/modules/leads/lead-utils";

const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:import" });
  if ("errorResponse" in auth) return auth.errorResponse;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const mappingRaw = formData.get("mapping");
    const consentBasis = String(formData.get("consentBasis") ?? "").trim();
    const campaignName = String(formData.get("campaignName") ?? "").trim() || null;
    const sourceCode = String(formData.get("sourceCode") ?? "CSV_IMPORT").trim();
    const teamId = String(formData.get("teamId") || "") || null;
    if (teamId && !await prisma.team.findFirst({where:{id:teamId,isActive:true}})) {
      return NextResponse.json({error:"INVALID_TEAM",message:"Select an active team."},{status:400});
    }
    // An import always fills the reserve. Allocation requires an explicit manager action.
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "MISSING_FILE", message: "File is required" }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_IMPORT_BYTES) {
      return NextResponse.json(
        { error: "INVALID_FILE_SIZE", message: "File must be non-empty and under 30 MB." },
        { status: 400 },
      );
    }
    if (consentBasis.length > 255 || (campaignName?.length ?? 0) > 120) {
      return NextResponse.json({error:"INPUT_TOO_LONG",message:"Use up to 255 characters for source and 120 for campaign."},{status:400});
    }
    if (!consentBasis) {
      return NextResponse.json(
        {
          error: "CONSENT_BASIS_REQUIRED",
          message: "Please record the legal source / consent basis for this import batch.",
        },
        { status: 400 },
      );
    }

    let mapping: ColumnMapping;
    try {
      mapping = JSON.parse(String(mappingRaw)) as ColumnMapping;
    } catch {
      return NextResponse.json(
        { error: "INVALID_MAPPING", message: "Invalid column mapping." },
        { status: 400 },
      );
    }

    if (!mapping.primaryPhone) {
      return NextResponse.json(
        { error: "PHONE_COLUMN_REQUIRED", message: "Please select the Mobile / Phone Number column before importing." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { headers, rows } = await parseSpreadsheetBuffer(buffer, file.name);
    if (!headers.includes(mapping.primaryPhone)) {
      return NextResponse.json(
        {
          error: "PHONE_COLUMN_MISSING",
          message: `Column "${mapping.primaryPhone}" was not found in the uploaded file.`,
        },
        { status: 400 },
      );
    }

    const [courses, source] = await Promise.all([
      prisma.course.findMany({ where: { isActive: true } }),
      prisma.leadSource.findUnique({ where: { code: sourceCode } }),
    ]);

    const resolveCourseId = (raw: string | null) => {
      if (!raw) return null;
      const lower = raw.toLowerCase();
      return (
        courses.find(
          (c) => c.code.toLowerCase() === lower || c.name.toLowerCase().includes(lower),
        )?.id ?? null
      );
    };

    const result = await prisma.$transaction(
      async (tx) => {
        const batch = await tx.leadImportBatch.create({
          data: {
            fileName: file.name,
            sourceId: source?.id ?? null,
            campaignName,
            consentBasis,
            totalRows: rows.length,
            importedById: auth.actor.id,
          },
        });

        let insertedRows = 0;
        let mergedRows = 0;
        let skippedRows = 0;
        let invalidRows = 0;
        const assignedRows = 0;
        const seenPhones = new Set<string>();
        const yearStr = new Date().getFullYear();

        const mappedHeaders = new Set(Object.values(mapping).filter(Boolean) as string[]);
        const extraHeaders = headers.filter((h) => !mappedHeaders.has(h));

        // Bounded reads and bulk inserts stay below PostgreSQL parameter limits.
        // Keep the entire batch atomic so a failed upload never releases partial data.
        for (let start = 0; start < rows.length; start += 500) {
          const rawSlice = rows.slice(start, start + 500);
          const chunk = rawSlice.map(row => normalizeImportRow(row, mapping));
          const pending = [];
          for (let i = 0; i < chunk.length; i++) {
            const item = chunk[i];
            const rawRow = rawSlice[i];
            if (!item.valid || !item.primaryPhoneE164) {
              invalidRows++;
              continue;
            }
            if (seenPhones.has(item.primaryPhoneE164)) {
              skippedRows++;
              continue;
            }
            seenPhones.add(item.primaryPhoneE164);

            // Preserve ALL extra/unmapped columns (e.g. State, Hall Ticket, College Code, etc.)
            const customFields: Record<string, string> = {};
            for (const h of extraHeaders) {
              const val = rawRow[h] !== undefined && rawRow[h] !== null ? String(rawRow[h]).trim() : "";
              if (val) customFields[h] = val.slice(0, 500);
            }

            const courseId = resolveCourseId(item.courseRaw);
            const { score } = computeRuleBasedLeadScore({
                courseId,
                examYear: item.examYear,
                city: item.city,
                guardianPhoneE164: item.guardianPhoneE164,
                email: item.email,
              });

            pending.push({
              id: crypto.randomUUID(),
              lead_code: `IMP-${yearStr}-${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`,
              student_name: item.studentName, guardian_name: item.guardianName,
              contact_person_type: item.guardianName ? "BOTH" : "STUDENT",
              primary_phone_e164: item.primaryPhoneE164, guardian_phone_e164: item.guardianPhoneE164,
              email: item.email, course_id: courseId, exam_year: item.examYear, city: item.city,
              district: item.district, mandal: item.mandal, village_town: item.villageTown,
              school_college: item.schoolCollege, preferred_college: item.preferredCollege,
              education_level: item.educationLevel, coaching_type: item.coachingType,
              preferred_language: item.preferredLanguage, source_id: source?.id ?? null,
              campaign_name: campaignName, import_batch_id: batch.id, consent_notes: consentBasis,
              lead_score: score, notes: item.notes, assigned_team_id: teamId,
              custom_fields: Object.keys(customFields).length > 0 ? customFields : null,
            });
          }
          if (!pending.length) continue;
          // One parameterized statement per chunk. Existing ownership, consent, DNC,
          // call history and admissions must never be reset by a repeated upload.
          const [saved] = await tx.$queryRaw<{ inserted: number }[]>`
            WITH saved AS (
              INSERT INTO leads (
                id, lead_code, student_name, guardian_name, contact_person_type, primary_phone_e164,
                guardian_phone_e164, email, course_id, exam_year, city, district, mandal, village_town,
                school_college, preferred_college, education_level, coaching_type, preferred_language,
                source_id, campaign_name, import_batch_id, consent_notes, lead_score, notes, assigned_team_id,
                custom_fields, updated_at
              )
              SELECT id, lead_code, student_name, guardian_name, contact_person_type, primary_phone_e164,
                guardian_phone_e164, email, course_id, exam_year, city, district, mandal, village_town,
                school_college, preferred_college, education_level, coaching_type, preferred_language,
                source_id, campaign_name, import_batch_id, consent_notes, lead_score, notes, assigned_team_id,
                custom_fields, NOW()
              FROM jsonb_populate_recordset(NULL::leads, ${JSON.stringify(pending)}::jsonb)
              ON CONFLICT (primary_phone_e164) DO UPDATE SET
                guardian_name = COALESCE(NULLIF(leads.guardian_name,''), EXCLUDED.guardian_name),
                guardian_phone_e164 = COALESCE(NULLIF(leads.guardian_phone_e164,''), EXCLUDED.guardian_phone_e164),
                email = COALESCE(NULLIF(leads.email,''), EXCLUDED.email),
                course_id = COALESCE(leads.course_id, EXCLUDED.course_id),
                exam_year = COALESCE(leads.exam_year, EXCLUDED.exam_year),
                city = COALESCE(NULLIF(leads.city,''), EXCLUDED.city),
                district = COALESCE(NULLIF(leads.district,''), EXCLUDED.district),
                mandal = COALESCE(NULLIF(leads.mandal,''), EXCLUDED.mandal),
                village_town = COALESCE(NULLIF(leads.village_town,''), EXCLUDED.village_town),
                school_college = COALESCE(NULLIF(leads.school_college,''), EXCLUDED.school_college),
                preferred_college = COALESCE(NULLIF(leads.preferred_college,''), EXCLUDED.preferred_college),
                education_level = COALESCE(NULLIF(leads.education_level,''), EXCLUDED.education_level),
                campaign_name = COALESCE(NULLIF(leads.campaign_name,''), EXCLUDED.campaign_name),
                custom_fields = CASE
                  WHEN EXCLUDED.custom_fields IS NULL THEN leads.custom_fields
                  ELSE COALESCE(leads.custom_fields, '{}'::jsonb) || EXCLUDED.custom_fields
                END,
                notes = CASE WHEN NULLIF(leads.notes,'') IS NULL THEN EXCLUDED.notes
                  WHEN EXCLUDED.notes IS NULL OR strpos(leads.notes,EXCLUDED.notes)>0 THEN leads.notes
                  ELSE leads.notes || chr(10) || '[Import merge]: ' || EXCLUDED.notes END,
                updated_at = NOW()
              RETURNING import_batch_id
            ) SELECT count(*)::int AS inserted FROM saved WHERE import_batch_id = ${batch.id}::uuid
          `;
          insertedRows += saved.inserted;
          mergedRows += pending.length - saved.inserted;
        }

        const updatedBatch = await tx.leadImportBatch.update({
          where: { id: batch.id },
          data: {
            insertedRows,
            mergedRows,
            skippedRows,
            invalidRows,
            summaryJson: { insertedRows, mergedRows, skippedRows, invalidRows, assignedRows },
          },
        });

        await writeAuditLog(
          {
            actorId: auth.actor.id,
            action: "LEAD_IMPORT_COMMITTED",
            entityType: "LeadImportBatch",
            entityId: batch.id,
            summary: `Imported ${file.name}: ${insertedRows} inserted (${assignedRows} auto-assigned), ${mergedRows} merged, ${invalidRows} invalid`,
          },
          tx,
        );

        return { batch: updatedBatch, assignedRows };
      },
      { maxWait: 10000, timeout: 600000 },
    );

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("Import commit error", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json(
      {
        error: "IMPORT_FAILED",
        message: "Import rolled back. Check your data and database connection, then retry. No partial batch was saved.",
      },
      { status: 500 },
    );
  }
}
