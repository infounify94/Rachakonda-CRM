import type { Prisma, CallRecord, Lead } from "@prisma/client";
import { z } from "zod";
import { URGENT_INTERESTS } from "@/lib/crm-constants";
import { writeAuditLog } from "@/server/modules/audit";
import type { ValidatedDispositionOutcome } from "./disposition";

export const dispositionSchema = z.object({
  connectivityDisposition: z.enum([
    "CONNECTED",
    "NO_ANSWER",
    "BUSY",
    "SWITCHED_OFF",
    "NOT_REACHABLE",
    "OUT_OF_COVERAGE",
    "CALL_DECLINED",
    "INVALID_NUMBER",
    "CALL_DROPPED",
    "PROVIDER_FAILURE",
    "TECHNICAL_FAILURE",
  ]),
  interestDisposition: z
    .enum([
      "HIGHLY_INTERESTED",
      "INTERESTED",
      "CONSIDERING",
      "WANTS_BROCHURE",
      "WANTS_DEMO",
      "WANTS_COUNSELLING",
      "NEEDS_PARENT_DISCUSSION",
      "CALLBACK_REQUESTED",
      "NOT_INTERESTED",
      "ALREADY_ENROLLED_ELSEWHERE",
      "NOT_ELIGIBLE",
      "WRONG_AUDIENCE",
      "DO_NOT_CONTACT",
    ])
    .optional()
    .nullable(),
  whoSpoke: z.enum(["STUDENT", "PARENT_GUARDIAN", "BOTH", "OTHER", "UNKNOWN"]).optional(),
  allowPriorInterest: z.boolean().optional().default(false),
  sendBrochureEmail: z.boolean().optional(),
  timingSource: z.enum(["ANDROID_LOG", "ANDROID_FALLBACK"]).optional(),
  ringingSeconds: z.number().int().min(0).max(14400).optional(),
  fallbackReason: z.string().max(160).optional(),
  reportedEnd: z.string().datetime({ offset:true }).optional(),
  reportedStart: z.string().datetime({ offset:true }).optional(),
  connectedDurationSeconds: z.number().int().min(0).max(14400).optional(),
  objectionTags: z.array(z.string().max(40)).max(6).optional().default([]),
  agentNotes: z.string().max(2000).optional().nullable(),
  followUpDueAt: z.string().datetime({ offset: true }).optional().nullable(),
  followUpReason: z.string().max(255).optional().nullable(),
  followUpPriority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional().default("MEDIUM"),
});

export async function saveOutcome(
  tx: Prisma.TransactionClient, call: CallRecord & { lead: Lead }, actorId: string,
  input: z.infer<typeof dispositionSchema>, validation: ValidatedDispositionOutcome,
) {
    // Only allow sandbox calls to record client duration; real provider duration comes from webhooks
    const durationToStore = call.isSandbox
      ? (input.connectedDurationSeconds ?? call.connectedDurationSeconds)
      : call.connectedDurationSeconds;

    const updatedCall = await tx.callRecord.update({
      where: { id: call.id },
      data: {
        connectivityDisposition: validation.connectivityDisposition,
        interestDisposition: validation.interestDisposition,
        whoSpoke: validation.whoSpoke,
        callStatus:
          validation.connectivityDisposition === "CONNECTED" ? "COMPLETED" : "MISSED",
        endedAt: call.provider==="manual" && input.timingSource==="ANDROID_LOG" ? call.endedAt : call.endedAt ?? new Date(),
        connectedDurationSeconds: durationToStore,
        objectionTags: input.objectionTags,
        agentNotes: input.agentNotes?.trim() || call.agentNotes,
      },
    });

    const RETRYABLE_CONNECTIVITY = new Set([
      "NO_ANSWER",
      "BUSY",
      "SWITCHED_OFF",
      "NOT_REACHABLE",
      "OUT_OF_COVERAGE",
    ]);
    const MAX_AUTO_RETRIES = 5;

    let followUpDue = input.followUpDueAt ? new Date(input.followUpDueAt) : null;
    let autoRetryReason: string | null = null;
    if (
      !followUpDue &&
      !validation.triggersDnc &&
      RETRYABLE_CONNECTIVITY.has(validation.connectivityDisposition) &&
      call.lead.totalCallAttempts < MAX_AUTO_RETRIES &&
      call.lead.stage !== "ADMITTED" &&
      call.lead.stage !== "CLOSED_NOT_CONVERTED"
    ) {
      // Auto-retry in 4 hours; if past 20:00 IST, push to 10:00 AM IST next day
      const candidate = new Date(Date.now() + 4 * 60 * 60 * 1000);
      const istHour = Number(
        new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          hour12: false,
        }).format(candidate),
      );
      if (istHour >= 20 || istHour < 9) {
        const base = istHour >= 20 ? new Date(candidate.getTime() + 86_400_000) : candidate;
        const datePart = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(base);
        followUpDue = new Date(`${datePart}T10:00:00+05:30`);
      } else {
        followUpDue = candidate;
      }
      autoRetryReason = `Auto-retry (${validation.connectivityDisposition.replaceAll("_", " ")}, attempt ${call.lead.totalCallAttempts}/${MAX_AUTO_RETRIES})`;
    }

    if (call.provider === "manual" && !validation.triggersDnc) {
      await tx.followUpTask.updateMany({
        where: { leadId: call.leadId, assignedToId: actorId, status: "PENDING", dueAt: { lte: call.startedAt } },
        data: { status: "COMPLETED" },
      });
    }
    let followUp = null;
    if (followUpDue && !validation.triggersDnc && validation.suggestedStage !== "CLOSED_NOT_CONVERTED") {
      followUp = await tx.followUpTask.create({
        data: {
          leadId: call.leadId,
          assignedToId: call.lead.assignedAgentId ?? actorId,
          createdById: actorId,
          callRecordId: call.id,
          dueAt: followUpDue,
          priority: autoRetryReason ? "LOW" : input.followUpPriority,
          reason:
            input.followUpReason?.trim() ||
            autoRetryReason ||
            "Callback scheduled from call disposition",
        },
      });
    }

    // Preserve terminal/advanced stages when a follow-up call doesn't connect or is neutral
    const STAGE_RANK: Record<string, number> = {
      NEW: 1,
      ASSIGNED: 2,
      ATTEMPTING_CONTACT: 3,
      QUALIFIED_INTERESTED: 4,
      COUNSELLING_BOOKED: 5,
      ADMITTED: 6,
      CLOSED_NOT_CONVERTED: 3,
    };
    const isProtectedStage =
      call.lead.stage === "ADMITTED" ||
      (call.lead.stage === "COUNSELLING_BOOKED" &&
        (STAGE_RANK[validation.suggestedStage] ?? 0) < STAGE_RANK.COUNSELLING_BOOKED);

    const nextStage = call.lead.stage === "ADMITTED" ? "ADMITTED" : validation.triggersDnc
      ? "CLOSED_NOT_CONVERTED"
      : isProtectedStage
        ? call.lead.stage
        : validation.suggestedStage;

    if (nextStage === "CLOSED_NOT_CONVERTED" && !validation.triggersDnc) {
      await tx.followUpTask.updateMany({
        where: { leadId: call.leadId, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
    }
    if (validation.triggersDnc) {
      await tx.followUpTask.updateMany({
        where: { leadId: call.leadId, status: "PENDING" },
        data: { status: "CANCELLED", notes: "Cancelled due to Do Not Contact request on call" },
      });
    }

    const CLEAR_URGENT_INTERESTS = new Set([
      "NOT_INTERESTED",
      "ALREADY_ENROLLED_ELSEWHERE",
      "NOT_ELIGIBLE",
      "WRONG_AUDIENCE",
      "DO_NOT_CONTACT",
    ]);
    const nextIsUrgent = validation.triggersDnc
      ? false
      : validation.interestDisposition && URGENT_INTERESTS.has(validation.interestDisposition)
        ? true
        : validation.interestDisposition && CLEAR_URGENT_INTERESTS.has(validation.interestDisposition)
          ? false
          : call.lead.isUrgent;

    const nextTask = await tx.followUpTask.findFirst({
      where: { leadId: call.leadId, status: "PENDING" },
      orderBy: { dueAt: "asc" }, select: { dueAt: true },
    });
    const updatedLead = await tx.lead.update({
      where: { id: call.leadId },
      data: {
        latestConnectivity: validation.connectivityDisposition,
        latestInterest: validation.interestDisposition ?? call.lead.latestInterest,
        lastCalledById: actorId,
        isUrgent: nextIsUrgent,
        stage: nextStage,
        isDnc: validation.triggersDnc ? true : call.lead.isDnc,
        allowCall: validation.triggersDnc ? false : call.lead.allowCall,
        allowWhatsapp: validation.triggersDnc ? false : call.lead.allowWhatsapp,
        allowEmail: validation.triggersDnc ? false : call.lead.allowEmail,
        leadScore: validation.triggersDnc ? 0 : call.lead.leadScore,
        dncReason: validation.triggersDnc ? "Student/Parent requested Do Not Contact on call" : call.lead.dncReason,
        dncUpdatedAt: validation.triggersDnc ? new Date() : call.lead.dncUpdatedAt,
        nextFollowUpAt: nextTask?.dueAt ?? null,
      },
    });

    await writeAuditLog(
      {
        actorId: actorId,
        leadId: call.leadId,
        action: "CALL_DISPOSITION_SAVED",
        entityType: "CallRecord",
        entityId: call.id,
        summary: `Saved call disposition: ${validation.connectivityDisposition}${validation.interestDisposition ? ` / ${validation.interestDisposition}` : ""} (Spoke: ${validation.whoSpoke})`,
      },
      tx,
    );

    return { updatedCall, updatedLead, followUp };
}
