import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const RETRY_BACKLOG_STATUSES = [
  "NO_ANSWER",
  "BUSY",
  "SWITCHED_OFF",
  "NOT_REACHABLE",
  "OUT_OF_COVERAGE",
  "CALL_DROPPED",
] as const;

const releaseSchema = z.object({
  sourceTeamId: z.string().uuid().optional().nullable(),
  targetTeamId: z.string().uuid().optional().nullable(),
  limit: z.number().int().min(1).max(500).default(100),
  dryRun: z.boolean().default(false),
  reason: z.string().trim().min(2).max(200).default("Released not-connected backlog for retry"),
});

function baseBacklogWhere(): Prisma.LeadWhereInput {
  return {
    isDnc: false,
    allowCall: true,
    stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
    latestConnectivity: { in: [...RETRY_BACKLOG_STATUSES] },
    admissionFormSubmittedAt: null,
    admissions: { none: {} },
    followUpTasks: {
      none: {
        status: "PENDING",
        NOT: { reason: { startsWith: "Auto-retry" } },
      },
    },
  };
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const supTeams = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));
  if (isSupervisor && supTeams.length === 0) {
    return NextResponse.json({ assignedBacklogCount: 0, unassignedBacklogCount: 0 });
  }

  const base = baseBacklogWhere();
  const [assignedBacklogCount, unassignedBacklogCount] = await Promise.all([
    prisma.lead.count({
      where: {
        ...base,
        assignedAgentId: { not: null },
        ...(isSupervisor ? { assignedTeamId: { in: supTeams } } : {}),
      },
    }),
    prisma.lead.count({
      where: {
        ...base,
        assignedAgentId: null,
      },
    }),
  ]);

  return NextResponse.json({ assignedBacklogCount, unassignedBacklogCount });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => ({}));
  const parsed = releaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const supTeams = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));
  const { sourceTeamId, targetTeamId, limit, dryRun, reason } = parsed.data;

  if (isSupervisor && supTeams.length === 0) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "You are not assigned to any active team." },
      { status: 403 },
    );
  }
  if (isSupervisor && sourceTeamId && !supTeams.includes(sourceTeamId)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Supervisors can only release backlog from their own team." },
      { status: 403 },
    );
  }

  const where: Prisma.LeadWhereInput = {
    ...baseBacklogWhere(),
    assignedAgentId: { not: null },
    ...(sourceTeamId
      ? { assignedTeamId: sourceTeamId }
      : isSupervisor
        ? { assignedTeamId: { in: supTeams } }
        : {}),
  };

  if (dryRun) {
    const eligibleCount = await prisma.lead.count({ where });
    return NextResponse.json({ eligibleCount, wouldRelease: Math.min(eligibleCount, limit) });
  }

  const result = await prisma.$transaction(async (tx) => {
    const leads = await tx.lead.findMany({
      where,
      select: { id: true, assignedAgentId: true, assignedTeamId: true },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    if (leads.length === 0) {
      return { releasedCount: 0 };
    }

    const ids = leads.map((l) => l.id);

    await tx.followUpTask.updateMany({
      where: {
        leadId: { in: ids },
        status: "PENDING",
        reason: { startsWith: "Auto-retry" },
      },
      data: {
        status: "CANCELLED",
        notes: "Released to shared Retry Backlog for cross-team retry",
      },
    });

    await tx.lead.updateMany({
      where: { id: { in: ids } },
      data: {
        assignedAgentId: null,
        assignedTeamId: targetTeamId ?? null,
        assignedAt: null,
        nextFollowUpAt: null,
        stage: "NEW",
      },
    });

    await tx.leadAssignment.createMany({
      data: leads.map((l) => ({
        leadId: l.id,
        fromAgentId: l.assignedAgentId,
        toAgentId: null,
        assignedById: auth.actor.id,
        mode: "SUPERVISOR_REASSIGN" as const,
        reason,
      })),
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        entityType: "Lead",
        entityId: ids[0],
        action: "BACKLOG_RELEASED_FOR_RETRY",
        summary: `Released ${leads.length} not-connected lead(s) to ${targetTeamId ? "target team" : "shared"} Retry Backlog`,
        metadata: {
          releasedCount: leads.length,
          sourceTeamId: sourceTeamId ?? null,
          targetTeamId: targetTeamId ?? null,
          reason,
        },
      },
      tx,
    );

    return { releasedCount: leads.length };
  });

  return NextResponse.json(result);
}
