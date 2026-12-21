import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const patchFollowUpSchema = z.object({
  action: z.enum(["COMPLETE", "RESCHEDULE", "CANCEL"]),
  dueAt: z.string().datetime({ offset: true }).optional(),
  reason: z.string().min(2).max(255).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const task = await prisma.followUpTask.findFirst({
    where: { id, lead: scopeWhere },
  });

  if (!task) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Follow-up task not found or access denied" },
      { status: 404 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = patchFollowUpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid action" },
      { status: 400 },
    );
  }

  if (parsed.data.action === "RESCHEDULE" && (!parsed.data.dueAt || !parsed.data.reason)) {
    return NextResponse.json(
      {
        error: "RESCHEDULE_DETAILS_REQUIRED",
        message: "Rescheduling requires both a new due date/time and a reason.",
      },
      { status: 400 },
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (parsed.data.action === "COMPLETE") {
      const done = await tx.followUpTask.update({
        where: { id: task.id },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: task.leadId,
          action: "FOLLOWUP_COMPLETED",
          entityType: "FollowUpTask",
          entityId: task.id,
          summary: `Completed follow-up task: ${task.reason}`,
        },
        tx,
      );
      return done;
    }

    if (parsed.data.action === "CANCEL") {
      const cancelled = await tx.followUpTask.update({
        where: { id: task.id },
        data: {
          status: "CANCELLED",
          rescheduleReason: parsed.data.reason ?? "Cancelled by user",
        },
      });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: task.leadId,
          action: "FOLLOWUP_CANCELLED",
          entityType: "FollowUpTask",
          entityId: task.id,
          summary: `Cancelled follow-up task: ${parsed.data.reason ?? "No reason"}`,
        },
        tx,
      );
      return cancelled;
    }

    const nextDue = new Date(parsed.data.dueAt!);
    const rescheduled = await tx.followUpTask.update({
      where: { id: task.id },
      data: {
        dueAt: nextDue,
        status: "PENDING",
        rescheduleCount: { increment: 1 },
        rescheduleReason: parsed.data.reason,
      },
    });
    await tx.lead.update({
      where: { id: task.leadId },
      data: { nextFollowUpAt: nextDue },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: task.leadId,
        action: "FOLLOWUP_RESCHEDULED",
        entityType: "FollowUpTask",
        entityId: task.id,
        summary: `Rescheduled follow-up to ${nextDue.toISOString()} (${parsed.data.reason})`,
      },
      tx,
    );
    return rescheduled;
  });

  return NextResponse.json({ task: updated });
}
