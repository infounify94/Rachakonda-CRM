import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import {
  buildCourseBrochureWhatsAppUrl,
  sendCourseBrochureEmail,
} from "@/server/modules/notifications";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "calls:execute" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: leadId } = await context.params;
  if (!UUID_RE.test(leadId)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: leadId }, scopeWhere] },
    include: { course: { select: { code: true } } },
  });
  if (!lead) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Student not found or access denied" }, { status: 404 });
  }
  if (lead.isDnc) {
    return NextResponse.json(
      { error: "DNC_SUPPRESSED", message: "Cannot send brochure to a Do Not Contact lead." },
      { status: 403 },
    );
  }
  if (!lead.allowEmail) {
    return NextResponse.json(
      { error: "EMAIL_NOT_PERMITTED", message: "Student has not opted in for email communication." },
      { status: 400 },
    );
  }
  if (!lead.email) {
    return NextResponse.json(
      { error: "MISSING_EMAIL", message: "No email address is saved on this student profile." },
      { status: 400 },
    );
  }

  const res = await sendCourseBrochureEmail({
    to: lead.email,
    studentName: lead.studentName,
    courseCode: lead.course?.code,
    coachingType: lead.coachingType,
    callerName: auth.actor.name,
    city: lead.district ?? lead.city,
  });

  await writeAuditLog({
    actorId: auth.actor.id,
    leadId: lead.id,
    action: res.success ? "BROCHURE_EMAIL_SENT" : "BROCHURE_EMAIL_FAILED",
    entityType: "Lead",
    entityId: lead.id,
    summary: res.success
      ? `Sent ${lead.course?.code ?? "coaching"} brochure email via ${res.provider}`
      : `Brochure email failed: ${res.reason ?? res.status ?? "provider error"}`,
  });

  const whatsappUrl = lead.allowWhatsapp
    ? buildCourseBrochureWhatsAppUrl({
        phoneE164: lead.primaryPhoneE164,
        studentName: lead.studentName,
        courseCode: lead.course?.code,
        coachingType: lead.coachingType,
        callerName: auth.actor.name,
        preferredLanguage: lead.preferredLanguage,
      })
    : null;

  return NextResponse.json(
    {
      ok: res.success,
      provider: res.provider ?? null,
      reason: res.success ? null : res.reason ?? "Email provider unavailable",
      whatsappUrl,
    },
    { status: res.success ? 200 : 502 },
  );
}
