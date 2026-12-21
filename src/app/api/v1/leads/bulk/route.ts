import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, hasPermission, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const bulkUpdateSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SET_STAGE"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    stage: z.enum([
      "NEW",
      "ASSIGNED",
      "ATTEMPTING_CONTACT",
      "QUALIFIED_INTERESTED",
      "COUNSELLING_BOOKED",
      "CLOSED_NOT_CONVERTED",
    ]),
    reason: z.string().min(2).max(255).default("Bulk stage update"),
  }),
  z.object({
    action: z.literal("MARK_DNC"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    reason: z.string().min(2).max(255).default("Bulk Do Not Contact suppression"),
  }),
  z.object({
    action: z.literal("FLAG_DELETE"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    reason: z.string().min(2).max(255).default("Duplicate / invalid / blank row flagged for deletion"),
  }),
  z.object({
    action: z.literal("UNFLAG_DELETE"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    reason: z.string().max(255).default("Cleared deletion flag"),
  }),
  z.object({
    action: z.literal("DELETE"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    reason: z.string().min(2).max(255).default("Admin deleted duplicate / invalid lead(s)"),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = bulkUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid bulk payload" },
      { status: 400 },
    );
  }

  // Only SUPER_ADMIN and ADMIN can permanently delete leads.
  // SUPERVISOR (Team Lead) may only FLAG_DELETE / UNFLAG_DELETE.
  if (parsed.data.action === "DELETE" && !hasPermission(auth.actor.role, "leads:delete")) {
    return NextResponse.json(
      {
        error: "FORBIDDEN",
        message: "Only Admin or Super Admin can permanently delete leads. Team Leads can mark them for deletion.",
      },
      { status: 403 },
    );
  }

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const supTeams = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));
  const canTouchSharedPool =
    isSupervisor && (parsed.data.action === "FLAG_DELETE" || parsed.data.action === "UNFLAG_DELETE");

  const scopeWhere: Prisma.LeadWhereInput = canTouchSharedPool
    ? {
        OR: [
          { assignedAgentId: null, assignedTeamId: null },
          ...(supTeams.length > 0 ? [{ assignedTeamId: { in: supTeams } }] : []),
          { assignedAgentId: auth.actor.id },
        ],
      }
    : buildLeadScopeWhere(auth.actor);

  const matchingLeads = await prisma.lead.findMany({
    where: {
      AND: [scopeWhere, { id: { in: parsed.data.leadIds } }],
    },
    select: {
      id: true,
      leadCode: true,
      stage: true,
      customFields: true,
      _count: { select: { admissions: true, registrationPayments: true } },
    },
  });

  if (matchingLeads.length === 0) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "No permitted leads matched the bulk request" },
      { status: 404 },
    );
  }

  const targetIds = matchingLeads.map((item) => item.id);
  const now = new Date();

  if (parsed.data.action === "FLAG_DELETE") {
    const reason = parsed.data.reason.trim();
    const flagObj = {
      requestedAt: now.toISOString(),
      requestedById: auth.actor.id,
      requestedByName: auth.actor.name,
      requestedByRole: auth.actor.role,
      reason,
    };

    const eligibleIds = matchingLeads
      .filter((l) => l.stage !== "ADMITTED" && l._count.admissions === 0)
      .map((l) => l.id);

    if (eligibleIds.length === 0) {
      return NextResponse.json(
        { error: "PROTECTED_RECORD", message: "Admitted students cannot be flagged for deletion." },
        { status: 409 },
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE leads
        SET custom_fields = COALESCE(custom_fields, '{}'::jsonb) || jsonb_build_object('deletionFlag', ${JSON.stringify(flagObj)}::jsonb),
            updated_at = NOW()
        WHERE id = ANY(${eligibleIds}::uuid[])
      `;
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          action: "LEADS_FLAGGED_FOR_DELETION",
          entityType: "Lead",
          summary: `Flagged ${eligibleIds.length} lead(s) for deletion: ${reason}`,
          metadata: { leadIds: eligibleIds, reason },
        },
        tx,
      );
    });

    return NextResponse.json({
      updatedCount: eligibleIds.length,
      skippedCount: matchingLeads.length - eligibleIds.length,
      action: "FLAG_DELETE",
    });
  }

  if (parsed.data.action === "UNFLAG_DELETE") {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE leads
        SET custom_fields = COALESCE(custom_fields, '{}'::jsonb) - 'deletionFlag',
            updated_at = NOW()
        WHERE id = ANY(${targetIds}::uuid[])
      `;
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          action: "LEADS_DELETION_FLAG_CLEARED",
          entityType: "Lead",
          summary: `Cleared deletion flag on ${targetIds.length} lead(s)`,
          metadata: { leadIds: targetIds },
        },
        tx,
      );
    });

    return NextResponse.json({ updatedCount: targetIds.length, action: "UNFLAG_DELETE" });
  }

  if (parsed.data.action === "DELETE") {
    const deletable = matchingLeads.filter(
      (l) => l.stage !== "ADMITTED" && l._count.admissions === 0 && l._count.registrationPayments === 0,
    );
    if (deletable.length === 0) {
      return NextResponse.json(
        {
          error: "PROTECTED_RECORD",
          message: "Cannot delete admitted students or leads with payment receipts.",
        },
        { status: 409 },
      );
    }
    const delIds = deletable.map((l) => l.id);
    const delCodes = deletable.map((l) => l.leadCode);
    const reason = parsed.data.reason.trim();

    await prisma.$transaction(async (tx) => {
      await tx.auditLog.updateMany({
        where: { leadId: { in: delIds } },
        data: { leadId: null },
      });
      await tx.leadAssignment.deleteMany({ where: { leadId: { in: delIds } } });
      await tx.followUpTask.deleteMany({ where: { leadId: { in: delIds } } });
      await tx.counsellingBooking.deleteMany({ where: { leadId: { in: delIds } } });
      await tx.callRecord.deleteMany({ where: { leadId: { in: delIds } } });
      await tx.lead.deleteMany({ where: { id: { in: delIds } } });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          action: "LEADS_BULK_DELETED",
          entityType: "Lead",
          summary: `Deleted ${delIds.length} lead(s): ${reason}`,
          metadata: { leadCodes: delCodes, reason },
        },
        tx,
      );
    });

    return NextResponse.json({
      deletedCount: delIds.length,
      skippedCount: matchingLeads.length - delIds.length,
      action: "DELETE",
    });
  }

  if (parsed.data.action === "MARK_DNC") {
    const reason = parsed.data.reason.trim();
    await prisma.$transaction([
      prisma.lead.updateMany({
        where: { id: { in: targetIds } },
        data: {
          stage: "CLOSED_NOT_CONVERTED",
          latestInterest: "DO_NOT_CONTACT",
          isDnc: true,
          dncReason: reason,
          dncUpdatedAt: now,
          allowCall: false,
          allowWhatsapp: false,
          allowEmail: false,
          leadScore: 0,
        },
      }),
      prisma.followUpTask.updateMany({
        where: { leadId: { in: targetIds }, status: "PENDING" },
        data: { status: "CANCELLED", notes: `Cancelled due to bulk DNC: ${reason}` },
      }),
    ]);

    await writeAuditLog({
      actorId: auth.actor.id,
      action: "LEADS_BULK_DNC",
      entityType: "Lead",
      summary: `Marked ${targetIds.length} lead(s) as Do Not Contact: ${reason}`,
      metadata: { leadIds: targetIds },
    });

    return NextResponse.json({
      updatedCount: targetIds.length,
      action: "MARK_DNC",
    });
  }

  // Do not let bulk SET_STAGE move DNC-suppressed leads back into active stages
  const nextStage = parsed.data.stage;
  const stageReason = parsed.data.reason.trim();
  const nonDncFilter = nextStage !== "CLOSED_NOT_CONVERTED" ? { isDnc: false } : {};
  const stageUpdated = await prisma.$transaction(async (tx) => {
    const res = await tx.lead.updateMany({
      where: { id: { in: targetIds }, stage: { not: "ADMITTED" }, ...nonDncFilter },
      data: { stage: nextStage },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "LEADS_BULK_STAGE",
        entityType: "Lead",
        summary: `Bulk moved ${res.count} lead(s) to stage ${nextStage} (${stageReason})`,
        metadata: { leadIds: targetIds, stage: nextStage, updatedCount: res.count },
      },
      tx,
    );
    return res;
  });

  return NextResponse.json({
    updatedCount: stageUpdated.count,
    action: "SET_STAGE",
    stage: nextStage,
  });
}
