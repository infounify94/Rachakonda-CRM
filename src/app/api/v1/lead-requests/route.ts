import { untouched } from "@/server/modules/calls/queue";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { allocate } from "@/server/modules/assignments/assignment-engine";
import { getDistrictMatchTerms } from "@/lib/district-normalize";

export const dynamic = "force-dynamic";

const createLeadRequestSchema = z.object({
  requestedCount: z.union([z.literal(10), z.literal(20)]),
  district: z.string().max(100).optional().nullable(),
  reason: z.string().max(255).optional(),
});

async function pickEligibleLeadIds(
  tx: Prisma.TransactionClient,
  opts: {
    limit: number;
    teamIds: string[] | null;
    preferredLanguages: string[] | null;
    district?: string | null;
    excludeIds: string[];
  },
): Promise<string[]> {
  if (opts.limit <= 0) return [];
  const teamClause =
    opts.teamIds === null
      ? Prisma.sql`assigned_team_id IS NULL`
      : Prisma.sql`assigned_team_id = ANY(${opts.teamIds}::uuid[])`;
  const langClause =
    opts.preferredLanguages && opts.preferredLanguages.length > 0
      ? Prisma.sql`AND preferred_language = ANY(${opts.preferredLanguages}::text[])`
      : Prisma.empty;
  let districtClause = Prisma.empty;
  if (opts.district && opts.district.trim()) {
    const trimmed = opts.district.trim();
    if (trimmed === "(UNSPECIFIED)") {
      districtClause = Prisma.sql`AND (district IS NULL OR TRIM(district) = '')`;
    } else {
      const terms = getDistrictMatchTerms(trimmed).map((t) => t.toUpperCase());
      if (terms.length > 0) {
        districtClause = Prisma.sql`AND UPPER(TRIM(COALESCE(district, ''))) = ANY(${terms}::text[])`;
      }
    }
  }
  const excludeClause =
    opts.excludeIds.length > 0
      ? Prisma.sql`AND id <> ALL(${opts.excludeIds}::uuid[])`
      : Prisma.empty;

  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id
    FROM leads
    WHERE assigned_agent_id IS NULL
      AND ${teamClause}
      AND is_dnc = false
      AND allow_call = true
      AND stage = 'NEW'
      AND total_call_attempts = 0
      AND latest_connectivity IS NULL
      AND (custom_fields IS NULL OR NOT (custom_fields ? 'deletionFlag'))
      ${districtClause}
      ${langClause}
      ${excludeClause}
    ORDER BY lead_score DESC, created_at ASC, id ASC
    LIMIT ${opts.limit}
  `;
  return rows.map((r) => r.id);
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const canReviewAll =
    auth.actor.role === "SUPER_ADMIN" ||
    auth.actor.role === "ADMIN" ||
    auth.actor.role === "SUPERVISOR";

  const requests = await prisma.leadRequest.findMany({
    where: auth.actor.role === "SUPERVISOR"
      ? {status:"PENDING",agent: {teamMemberships: {some: {teamId: {in: [...auth.actor.teamIds, ...auth.actor.ledTeamIds]}}}}}
      : canReviewAll ? {status:"PENDING"} : { agentId: auth.actor.id },
    include: {
      agent: { select: { id: true, name: true, email: true, preferredLanguages: true } },
      reviewedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: canReviewAll ? undefined : 40,
  });

  return NextResponse.json({ requests });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => ({}));
  const parsed = createLeadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Choose 10 or 20 new students" },
      { status: 400 },
    );
  }

  if (auth.actor.role !== "TELECALLER") {
    return NextResponse.json({error:"FORBIDDEN",message:"Only telecallers can request a batch."},{status:403});
  }

  const autoAssignEnabled = process.env.CRM_AUTO_ASSIGN_ON_REQUEST !== "false";

  return prisma.$transaction(async (tx) => {
    const agentId = auth.actor.id;
    // Serialize simultaneous requests from multiple tabs for this caller.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${agentId}::uuid FOR UPDATE`;

    const pending = await tx.leadRequest.findFirst({ where: { agentId, status: "PENDING" } });
    if (pending) {
      return NextResponse.json(
        { error: "REQUEST_ALREADY_PENDING", message: "Your previous request is awaiting review." },
        { status: 409 },
      );
    }

    const untouchedCount = await tx.lead.count({ where: { ...untouched, assignedAgentId: agentId } });
    if (untouchedCount) {
      return NextResponse.json(
        { error: "PENDING_QUEUE_TOO_HIGH", message: `Save outcomes for the remaining ${untouchedCount} students first.` },
        { status: 409 },
      );
    }

    const requestedCount = parsed.data.requestedCount;
    const requestedDistrict = parsed.data.district?.trim() || null;
    const reasonText =
      parsed.data.reason?.trim() ||
      (requestedDistrict ? `Ready for next batch (${requestedDistrict})` : "Ready for next batch");

    if (autoAssignEnabled) {
      const caller = await tx.user.findUnique({
        where: { id: agentId },
        select: {
          id: true,
          name: true,
          preferredLanguages: true,
          teamMemberships: {
            where: { team: { isActive: true } },
            select: { teamId: true },
          },
        },
      });

      const agentTeamIds = caller?.teamMemberships.map((m) => m.teamId) ?? [];
      const preferredLanguages = caller?.preferredLanguages ?? [];
      const pickedIds: string[] = [];

      // 1. Prefer caller's own team reserve (matching district + languages first, then any language in district)
      if (agentTeamIds.length > 0 && pickedIds.length < requestedCount) {
        if (preferredLanguages.length > 0) {
          pickedIds.push(
            ...(await pickEligibleLeadIds(tx, {
              limit: requestedCount - pickedIds.length,
              teamIds: agentTeamIds,
              preferredLanguages,
              district: requestedDistrict,
              excludeIds: pickedIds,
            })),
          );
        }
        if (pickedIds.length < requestedCount) {
          pickedIds.push(
            ...(await pickEligibleLeadIds(tx, {
              limit: requestedCount - pickedIds.length,
              teamIds: agentTeamIds,
              preferredLanguages: null,
              district: requestedDistrict,
              excludeIds: pickedIds,
            })),
          );
        }
      }

      // 2. Top up from shared unassigned pool (same chosen district if specified)
      if (pickedIds.length < requestedCount) {
        if (preferredLanguages.length > 0) {
          pickedIds.push(
            ...(await pickEligibleLeadIds(tx, {
              limit: requestedCount - pickedIds.length,
              teamIds: null,
              preferredLanguages,
              district: requestedDistrict,
              excludeIds: pickedIds,
            })),
          );
        }
        if (pickedIds.length < requestedCount) {
          pickedIds.push(
            ...(await pickEligibleLeadIds(tx, {
              limit: requestedCount - pickedIds.length,
              teamIds: null,
              preferredLanguages: null,
              district: requestedDistrict,
              excludeIds: pickedIds,
            })),
          );
        }
      }

      // If caller specifically requested a district that currently has 0 unassigned leads, fail softly with 409
      if (requestedDistrict && pickedIds.length === 0) {
        return NextResponse.json(
          {
            error: "DISTRICT_EMPTY",
            message: `No unassigned students left in ${requestedDistrict}. Pick another district or "Any District".`,
          },
          { status: 409 },
        );
      }

      if (pickedIds.length > 0) {
        const assignResult = await allocate(tx, {
          pool: "unassigned",
          leadIds: pickedIds,
          targetAgentId: agentId,
          mode: "MANUAL",
          reason: requestedDistrict
            ? `Self-service auto-assign batch (${requestedCount}, ${requestedDistrict})`
            : `Self-service auto-assign batch (${requestedCount} requested)`,
          actorId: agentId,
        });

        if (assignResult.assigned.length > 0) {
          const reqRecord = await tx.leadRequest.create({
            data: {
              agentId,
              requestedCount,
              pendingAtRequest: untouchedCount,
              status: "APPROVED",
              assignedCount: assignResult.assigned.length,
              reviewedAt: new Date(),
              reviewNote: requestedDistrict
                ? `Auto-assigned instantly from ${requestedDistrict}`
                : "Auto-assigned instantly (0 untouched remaining)",
              reason: reasonText,
            },
          });

          await writeAuditLog(
            {
              actorId: agentId,
              action: "LEAD_REQUEST_AUTO_ASSIGNED",
              entityType: "LeadRequest",
              entityId: reqRecord.id,
              summary: `Auto-assigned ${assignResult.assigned.length} of ${requestedCount} lead(s)${requestedDistrict ? ` from ${requestedDistrict}` : ""} to ${caller?.name ?? "caller"}`,
              metadata: {
                requestedCount,
                district: requestedDistrict,
                assignedCount: assignResult.assigned.length,
                skippedCount: assignResult.skipped.length,
              },
            },
            tx,
          );

          return NextResponse.json(
            {
              request: reqRecord,
              assignedCount: assignResult.assigned.length,
              district: requestedDistrict,
              autoAssigned: true,
            },
            { status: 201 },
          );
        }
      }
    }

    // Fallback: create PENDING request when capacity is reached, pool is empty, or auto-assign is disabled.
    const reqRecord = await tx.leadRequest.create({
      data: {
        agentId,
        requestedCount,
        pendingAtRequest: untouchedCount,
        reason: reasonText,
      },
    });

    await writeAuditLog(
      {
        actorId: agentId,
        action: "LEAD_BATCH_REQUESTED",
        entityType: "LeadRequest",
        entityId: reqRecord.id,
        summary: `Agent requested ${requestedCount} more leads (untouched: ${untouchedCount}, queued for review)`,
      },
      tx,
    );

    return NextResponse.json(
      {
        request: reqRecord,
        assignedCount: 0,
        autoAssigned: false,
      },
      { status: 201 },
    );
  }, { isolationLevel: "Serializable", timeout: 30000 });
}
