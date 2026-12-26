import { validTiming } from "@/lib/android-timing";
import { dispositionSchema, saveOutcome } from "@/server/modules/calls/save-outcome";
import { validateDispositionOutcome } from "@/server/modules/calls/disposition";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { getTelephonyProvider } from "@/server/modules/telephony/adapter";
import {
  BROCHURE_TRIGGER_INTERESTS,
  buildCourseBrochureWhatsAppUrl,
  sendCourseBrochureEmail,
} from "@/server/modules/notifications";

const createCallSchema = z.object({
  dialedNumberType: z.enum(["PRIMARY", "GUARDIAN", "ALTERNATE"]).default("PRIMARY"),
  outcome: dispositionSchema.optional(),
  mode: z.enum(["provider", "manual"]).default("provider"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "calls:execute" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: leadId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }
  const idempotencyKey = request.headers.get("idempotency-key")?.trim() || null;

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: leadId }, scopeWhere] },
    include: { course: { select: { code: true } } },
  });

  if (!lead) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Lead not found or access denied" },
      { status: 404 },
    );
  }

  if (idempotencyKey) {
    const existingCall = await prisma.callRecord.findFirst({
      where: { idempotencyKey, leadId: lead.id, agentId: auth.actor.id },
    });
    if (existingCall) {
      return NextResponse.json({ call: existingCall, deduplicated: true });
    }
  }

  if (lead.isDnc || !lead.allowCall) {
    return NextResponse.json(
      {
        error: "DNC_SUPPRESSED",
        message: "Outbound calls are blocked because this lead is marked Do Not Contact / Call Suppressed.",
      },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = createCallSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Invalid call initiation request" },
      { status: 400 },
    );
  }

  const outcome = parsed.data.outcome;
  const validation = outcome && validateDispositionOutcome(outcome);
  if (outcome && (parsed.data.mode !== "manual" || !validation?.valid ||
      (outcome.connectivityDisposition === "CONNECTED" && !outcome.interestDisposition))) {
    return NextResponse.json({ error: "INVALID_OUTCOME", message: validation?.error ?? "Choose a call result" }, { status: 400 });
  }

  const reportedStart = outcome?.reportedStart ? new Date(outcome.reportedStart) : undefined;
  const fromAndroid = outcome?.timingSource === "ANDROID_LOG";
  const fromFallback = outcome?.timingSource === "ANDROID_FALLBACK";
  const reportedEnd = outcome?.reportedEnd ? new Date(outcome.reportedEnd) : undefined;
  const ringingSeconds = fromAndroid ? (outcome?.ringingSeconds ?? 0) : 0;

  if (fromAndroid && outcome.connectivityDisposition === "CONNECTED" && (outcome.connectedDurationSeconds ?? 0) === 0) {
    return NextResponse.json(
      { error: "RINGING_ONLY", message: "Android recorded 0s talk time (ringing/unanswered only). Mark this call Not connected." },
      { status: 400 },
    );
  }
  if (fromFallback && !outcome?.fallbackReason?.trim()) {
    return NextResponse.json(
      { error: "FALLBACK_REASON_REQUIRED", message: "Enter why automatic Android call timing was unavailable." },
      { status: 400 },
    );
  }
  if ((reportedEnd && !fromAndroid) || (fromAndroid && (
      !reportedStart || outcome.connectedDurationSeconds === undefined ||
      (outcome.connectivityDisposition !== "CONNECTED" && outcome.connectedDurationSeconds !== 0) ||
      !validTiming({start:reportedStart.getTime(), end:reportedEnd?.getTime() ?? 0, seconds:outcome.connectedDurationSeconds, ringing: ringingSeconds})
  ))) {
    return NextResponse.json({error:"INVALID_TIME", message:"Check Android timing or use fallback with a reason."}, {status:400});
  }
  if (reportedStart && (reportedStart.getTime() > Date.now() || reportedStart < lead.createdAt)) {
    return NextResponse.json({ error:"INVALID_TIME", message:"Call time must be between student creation and now." }, { status:400 });
  }
  if (outcome?.interestDisposition === "CALLBACK_REQUESTED" && !outcome.followUpDueAt) {
    return NextResponse.json({ error:"MISSING_CALLBACK", message:"Choose a callback date and time." }, { status:400 });
  }
  if (outcome?.followUpDueAt && new Date(outcome.followUpDueAt).getTime() <= Date.now()) {
    return NextResponse.json({ error:"INVALID_CALLBACK", message:"Choose a future callback time." }, { status:400 });
  }

  let destinationPhone = lead.primaryPhoneE164;
  if (parsed.data.dialedNumberType === "GUARDIAN") {
    if (!lead.guardianPhoneE164) {
      return NextResponse.json(
        { error: "MISSING_GUARDIAN_PHONE", message: "No guardian phone is saved for this lead" },
        { status: 400 },
      );
    }
    destinationPhone = lead.guardianPhoneE164;
  } else if (parsed.data.dialedNumberType === "ALTERNATE") {
    if (!lead.alternatePhoneE164) {
      return NextResponse.json(
        { error: "MISSING_ALTERNATE_PHONE", message: "No alternate phone is saved for this lead" },
        { status: 400 },
      );
    }
    destinationPhone = lead.alternatePhoneE164;
  }

  const agent = await prisma.user.findUnique({
    where: { id: auth.actor.id },
    select: { phoneE164: true },
  });

  const callId = crypto.randomUUID();

  const initResult =
    parsed.data.mode === "provider"
      ? await getTelephonyProvider().initiateCall({
          callId,
          leadId: lead.id,
          agentId: auth.actor.id,
          agentPhoneE164: agent?.phoneE164 ?? null,
          destinationPhoneE164: destinationPhone,
        })
      : {
          provider: "manual",
          providerCallRef: `MAN-${crypto.randomUUID().slice(0, 12).toUpperCase()}`,
          initialStatus: "COMPLETED" as const,
          isSandbox: false,
          message: "Manual call attempt logged by agent",
        };

  const created = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM leads WHERE id=${lead.id}::uuid FOR UPDATE`;
    const current=await tx.lead.findFirst({
      where:{AND:[scopeWhere,{id:lead.id,assignedAgentId:lead.assignedAgentId,isDnc:false}]},select:{id:true}
    });
    if(!current) return null;
    const pending=outcome?await tx.pendingDial.findUnique({where:{leadId_agentId:{leadId:lead.id,agentId:auth.actor.id}}}):null;
    if(pending && pending.target!==parsed.data.dialedNumberType)return null;
    if(pending)await tx.pendingDial.delete({where:{id:pending.id}});
    const call = await tx.callRecord.create({
      data: {
        id: callId,
        leadId: lead.id,
        agentId: auth.actor.id,
        startedAt: reportedStart ?? pending?.createdAt,
        endedAt: reportedEnd,
        // Client-reported metadata only. Talk duration excludes ringing on standard Android CallLog.DURATION.
        rawProviderPayload: fromAndroid
          ? {
              timingSource: "ANDROID_LOG",
              observedEnd: !!reportedEnd,
              ringingSeconds,
              shortCall: outcome.connectivityDisposition === "CONNECTED" && (outcome.connectedDurationSeconds ?? 0) < 10,
            }
          : fromFallback
            ? {
                timingSource: "ANDROID_FALLBACK",
                fallbackReason: outcome.fallbackReason?.trim().slice(0, 160) ?? "Unavailable",
              }
            : undefined,
        connectedDurationSeconds: outcome?.connectivityDisposition === "CONNECTED" ? (outcome.connectedDurationSeconds ?? 0) : 0,
        provider: initResult.provider,
        providerCallRef: initResult.providerCallRef,
        idempotencyKey,
        direction: "OUTBOUND",
        dialedNumberType: parsed.data.dialedNumberType,
        dialedPhoneE164: destinationPhone,
        callStatus: initResult.initialStatus,
        isSandbox: initResult.isSandbox,
      },
    });

    const updatedLead = await tx.lead.update({
      where: { id: lead.id },
      data: {
        totalCallAttempts: { increment: 1 },
        firstContactedAt: lead.firstContactedAt && lead.firstContactedAt < call.startedAt ? lead.firstContactedAt : call.startedAt,
        lastContactedAt: lead.lastContactedAt && lead.lastContactedAt > call.startedAt ? lead.lastContactedAt : call.startedAt,
        stage: lead.stage === "NEW" || lead.stage === "ASSIGNED" ? "ATTEMPTING_CONTACT" : lead.stage,
      },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "CALL_INITIATED",
        entityType: "CallRecord",
        entityId: call.id,
        summary: `Initiated ${initResult.provider} call (${parsed.data.dialedNumberType})`,
      },
      tx,
    );

    if (outcome && validation) {
      const saved = await saveOutcome(tx, { ...call, lead: updatedLead }, auth.actor.id, outcome, validation);
      return saved.updatedCall;
    }
    return call;
  });

  if (!created) {
    return NextResponse.json(
      { message: "Check ownership and the number originally dialed, then refresh." },
      { status: 409 },
    );
  }

  // Best-effort post-call brochure email & WhatsApp link for interested students (never blocks saving call!)
  let brochureNotification: {
    eligible: boolean;
    emailSent: boolean;
    emailProvider: string | null;
    emailReason: string | null;
    whatsappUrl: string | null;
  } | null = null;

  const shouldSendBrochure =
    outcome &&
    validation &&
    validation.connectivityDisposition === "CONNECTED" &&
    !validation.triggersDnc &&
    validation.interestDisposition &&
    BROCHURE_TRIGGER_INTERESTS.has(validation.interestDisposition);

  if (shouldSendBrochure) {
    const whatsappUrl =
      lead.allowWhatsapp && !lead.isDnc
        ? buildCourseBrochureWhatsAppUrl({
            phoneE164: lead.primaryPhoneE164,
            studentName: lead.studentName,
            courseCode: lead.course?.code,
            coachingType: lead.coachingType,
            callerName: auth.actor.name,
            preferredLanguage: lead.preferredLanguage,
          })
        : null;

    let emailSent = false;
    let emailProvider: string | null = null;
    let emailReason: string | null = null;

    if (outcome.sendBrochureEmail !== false && lead.allowEmail && lead.email && !lead.isDnc) {
      const emailRes = await sendCourseBrochureEmail({
        to: lead.email,
        studentName: lead.studentName,
        courseCode: lead.course?.code,
        coachingType: lead.coachingType,
        callerName: auth.actor.name,
        city: lead.district ?? lead.city,
      }).catch(() => ({ success: false as const, reason: "Email send error", provider: undefined }));

      emailSent = emailRes.success;
      emailProvider = emailRes.provider ?? null;
      emailReason = emailRes.success ? null : (emailRes.reason ?? "Email provider unavailable");

      await writeAuditLog({
        actorId: auth.actor.id,
        leadId: lead.id,
        action: emailSent ? "BROCHURE_EMAIL_SENT" : "BROCHURE_EMAIL_FAILED",
        entityType: "Lead",
        entityId: lead.id,
        summary: emailSent
          ? `Auto-sent ${lead.course?.code ?? "coaching"} brochure email after interested call via ${emailProvider}`
          : `Auto brochure email skipped/failed: ${emailReason}`,
      }).catch(() => {});
    } else if (!lead.email) {
      emailReason = "No student email saved";
    } else if (!lead.allowEmail) {
      emailReason = "Email opt-in not enabled";
    }

    brochureNotification = {
      eligible: true,
      emailSent,
      emailProvider,
      emailReason,
      whatsappUrl,
    };
  }
  return NextResponse.json(
    {
      call: created,
      providerMessage: initResult.message,
      isSandbox: initResult.isSandbox,
      brochureNotification,
    },
    { status: 201 },
  );
}
