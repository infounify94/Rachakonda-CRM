import { singleMode } from "@/server/auth/single";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeIndianPhone } from "@/lib/phone";
import { writeAuditLog } from "@/server/modules/audit";
import {
  buildNonDestructiveMerge,
  computeRuleBasedLeadScore,
} from "@/server/modules/leads/lead-utils";
import { publicEnquirySchema } from "@/server/modules/leads/public-enquiry";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 15;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return false;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function authorizePublicClient(request: Request): "api_key" | "same_origin" | null {
  const configuredKey = process.env.PUBLIC_INTAKE_API_KEY;
  const providedKey = request.headers.get("x-public-api-key");

  if (providedKey && configuredKey && timingSafeEquals(providedKey, configuredKey)) {
    return "api_key";
  }

  // First-party /enquiry form hosted on the same CRM origin
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host === host) return "same_origin";
    } catch {
      return null;
    }
  }

  return null;
}

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const clientIp =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ??
    "unknown";

  if (isRateLimited(clientIp)) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many enquiries submitted. Please wait a minute and try again." },
      { status: 429 },
    );
  }

  const authMode = authorizePublicClient(request);
  if (!authMode) {
    return NextResponse.json(
      { error: "UNAUTHORIZED_ORIGIN", message: "Missing valid public intake API key or origin" },
      { status: 401 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = publicEnquirySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid enquiry" },
      { status: 400 },
    );
  }

  // Silent bot honeypot check
  if (parsed.data.websiteHp && parsed.data.websiteHp.trim().length > 0) {
    return NextResponse.json({ ok: true, referenceCode: "RECEIVED" }, { status: 201 });
  }

  const primaryPhone = normalizeIndianPhone(parsed.data.primaryPhone);
  if (!primaryPhone.valid || !primaryPhone.e164) {
    return NextResponse.json(
      { error: "INVALID_PHONE", message: primaryPhone.error ?? "Please enter a valid 10-digit Indian mobile number" },
      { status: 400 },
    );
  }

  const guardianPhone = parsed.data.guardianPhone
    ? normalizeIndianPhone(parsed.data.guardianPhone)
    : null;
  if (guardianPhone && !guardianPhone.valid) {
    return NextResponse.json(
      { error: "INVALID_GUARDIAN_PHONE", message: guardianPhone.error ?? "Invalid guardian phone" },
      { status: 400 },
    );
  }

  // Only API-key authenticated external sites may override sourceCode
  const effectiveSourceCode = authMode === "api_key" ? parsed.data.sourceCode : "WEBSITE_ENQUIRY";

  const [course, source, existing] = await Promise.all([
    parsed.data.courseCode
      ? prisma.course.findUnique({ where: { code: parsed.data.courseCode.trim().toUpperCase() } })
      : Promise.resolve(null),
    prisma.leadSource.findUnique({ where: { code: effectiveSourceCode } }),
    prisma.lead.findUnique({ where: { primaryPhoneE164: primaryPhone.e164 } }),
  ]);

  if (existing) {
    const patch = buildNonDestructiveMerge(existing, {
      studentName: parsed.data.studentName,
      guardianName: parsed.data.guardianName,
      guardianPhoneE164: guardianPhone?.e164 ?? null,
      email: parsed.data.email || null,
      courseId: course?.id ?? null,
      examYear: parsed.data.examYear ?? null,
      learningMode: parsed.data.learningMode,
      city: parsed.data.city,
      preferredLanguage: parsed.data.preferredLanguage,
      campaignName: parsed.data.campaignName,
      notes: parsed.data.notes,
    });

    await prisma.$transaction(async (tx) => {
      if (Object.keys(patch).length > 0) {
        await tx.lead.update({ where: { id: existing.id }, data: patch });
      }
      await writeAuditLog(
        {
          leadId: existing.id,
          action: "PUBLIC_ENQUIRY_MERGED",
          entityType: "Lead",
          entityId: existing.id,
          summary: `Repeat website enquiry merged into ${existing.leadCode}`,
          metadata: {
            utmSource: parsed.data.utmSource ?? null,
            utmCampaign: parsed.data.utmCampaign ?? null,
          },
        },
        tx,
      );
    });

    // Do not leak existing leadCode on duplicate phones (prevents phone enumeration)
    return NextResponse.json(
      {
        ok: true,
        referenceCode: "RECEIVED",
        message: "Thank you! Your enquiry has been recorded and our team will reach out.",
      },
      { status: 200 },
    );
  }

  const { score } = computeRuleBasedLeadScore({
    courseId: course?.id ?? null,
    examYear: parsed.data.examYear,
    city: parsed.data.city,
    guardianPhoneE164: guardianPhone?.e164 ?? null,
    email: parsed.data.email || null,
    learningMode: parsed.data.learningMode,
    allowCall: parsed.data.allowCall,
  });

  const leadCode = `WEB-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  const created = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        leadCode,
        studentName: parsed.data.studentName.trim(),
        guardianName: parsed.data.guardianName?.trim() || null,
        contactPersonType: parsed.data.contactPersonType,
        primaryPhoneE164: primaryPhone.e164!,
        guardianPhoneE164: guardianPhone?.e164 ?? null,
        email: parsed.data.email ? parsed.data.email.trim().toLowerCase() : null,
        courseId: course?.id ?? null,
        examYear: parsed.data.examYear ?? null,
        learningMode: parsed.data.learningMode,
        city: parsed.data.city?.trim() || null,
        preferredLanguage: parsed.data.preferredLanguage,
        sourceId: source?.id ?? null,
        campaignName: parsed.data.campaignName?.trim() || null,
        utmSource: parsed.data.utmSource?.trim() || null,
        utmMedium: parsed.data.utmMedium?.trim() || null,
        utmCampaign: parsed.data.utmCampaign?.trim() || null,
        allowCall: parsed.data.allowCall,
        allowWhatsapp: parsed.data.allowWhatsapp,
        allowEmail: parsed.data.allowEmail,
        consentNotes: "Public website form privacy consent accepted",
        leadScore: score,
        notes: parsed.data.notes?.trim() || null,
      },
    });

    await writeAuditLog(
      {
        leadId: lead.id,
        action: "PUBLIC_ENQUIRY_CREATED",
        entityType: "Lead",
        entityId: lead.id,
        summary: `Public website enquiry received (${lead.leadCode})`,
      },
      tx,
    );

    return lead;
  });

  return NextResponse.json(
    {
      ok: true,
      deduplicated: false,
      referenceCode: created.leadCode,
      message: "Thank you! Your enquiry has been received.",
    },
    { status: 201 },
  );
}
