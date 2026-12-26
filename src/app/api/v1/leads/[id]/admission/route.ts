import {conversionCredit} from "@/server/modules/admissions/credit";
import { connectedCall } from "@/server/modules/admissions/progress";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const admissionSchema = z.object({
  courseId: z.string().uuid().optional().nullable(),
  batchName: z.string().max(100).optional().nullable(),
  academicCycle: z.string().max(60).optional().nullable(),
  feeAmountInr: z.number().int().min(0).max(2000000).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  if(auth.actor.role!=="SUPER_ADMIN")return NextResponse.json({message:"Admin confirmation required"},{status:403});
  const { id: leadId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }
  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: leadId }, scopeWhere] },
    include: { admissions: { take: 1 } },
  });

  if (!lead) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Lead not found" }, { status: 404 });
  }

  if (lead.stage === "ADMITTED" || lead.admissions.length > 0) {
    return NextResponse.json(
      { error: "ALREADY_ADMITTED", message: "Admission has already been recorded for this student" },
      { status: 409 },
    );
  }

  if (lead.isDnc) {
    return NextResponse.json(
      { error: "DNC_SUPPRESSED", message: "Clear Do Not Contact suppression before confirming admission" },
      { status: 400 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = admissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid admission payload" }, { status: 400 });
  }

  const connectedCallCount = await prisma.callRecord.count({
    where: { leadId: lead.id, ...connectedCall },
  });
  const telecallingInfluenced = connectedCallCount > 0;

  const admission = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM leads WHERE id=${leadId}::uuid FOR UPDATE`;
    const lead=await tx.lead.findUniqueOrThrow({where:{id:leadId}});
    if(lead.coachingType!=="FREE" || await tx.registrationPayment.count({where:{leadId}}) || lead.isDnc || lead.stage==="ADMITTED" || await tx.admissionRecord.findFirst({where:{leadId}}))return null;
    const credit=await conversionCredit(tx,leadId);
    const year = new Date().getFullYear();
    const studentIdCode = `RKS-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const applicationNo =
      lead.applicationNo ?? `RS-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const created = await tx.admissionRecord.create({
      data: {
        ...credit,
        leadId: lead.id,
        courseId: parsed.data.courseId ?? lead.courseId,
        admittedById: auth.actor.id,
        batchName: parsed.data.batchName?.trim() || lead.batchPreference,
        academicCycle: parsed.data.academicCycle?.trim() || lead.academicCycle || null,
        studentIdCode,
        coachingType: lead.coachingType,
        feeAmountInr: parsed.data.feeAmountInr ?? null,
        telecallingInfluenced,
        notes: parsed.data.notes?.trim() || null,
      },
    });

    await tx.followUpTask.updateMany({
        where: { leadId: lead.id, status: "PENDING" },
        data: { status: "CANCELLED", notes: "Admission confirmed" },
      });
      await tx.lead.update({
      where: { id: lead.id },
      data: { stage: "ADMITTED", isUrgent: false, nextFollowUpAt: null, applicationNo },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "ADMISSION_CONFIRMED",
        entityType: "AdmissionRecord",
        entityId: created.id,
        summary: `Admission recorded (${telecallingInfluenced ? "Telecalling-influenced" : "Direct / No prior connected call"})`,
      },
      tx,
    );

    return created;
  });

  if(!admission)return NextResponse.json({message:"Admission unavailable or already saved."},{status:409});
  return NextResponse.json({ admission }, { status: 201 });
}
