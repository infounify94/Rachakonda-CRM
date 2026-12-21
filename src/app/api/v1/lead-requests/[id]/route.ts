import { untouched } from "@/server/modules/calls/queue";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { allocate } from "@/server/modules/assignments/assignment-engine";

const reviewSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  reviewNote: z.string().max(255).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  const allowedTeamIds = auth.actor.role === "SUPERVISOR" ? [...auth.actor.teamIds, ...auth.actor.ledTeamIds] : undefined;
  const leadReq = await prisma.leadRequest.findFirst({
    where: { id, ...(allowedTeamIds ? {agent: {teamMemberships: {some: {teamId: {in: allowedTeamIds}}}}} : {}) },
    include: { agent: { select: { id: true, name: true, preferredLanguages: true, teamMemberships:{select:{teamId:true}} } } },
  });

  if (!leadReq || leadReq.status !== "PENDING") {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Pending lead request not found" },
      { status: 404 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid review action" }, { status: 400 });
  }

  if (parsed.data.action === "REJECT") {
    const claimed = await prisma.$transaction(async (tx) => {
      const claim = await tx.leadRequest.updateMany({
        where: { id: leadReq.id, status: "PENDING" },
        data: {
          status: "REJECTED",
          reviewedById: auth.actor.id,
          reviewNote: parsed.data.reviewNote?.trim() || "Rejected by supervisor",
          reviewedAt: new Date(),
        },
      });
      if (claim.count === 0) return null;
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          action: "LEAD_REQUEST_REJECTED",
          entityType: "LeadRequest",
          entityId: leadReq.id,
          summary: `Rejected ${leadReq.agent.name}'s request for ${leadReq.requestedCount} leads`,
        },
        tx,
      );
      return tx.leadRequest.findUnique({ where: { id: leadReq.id } });
    });
    if (!claimed) {
      return NextResponse.json(
        { error: "CONFLICT", message: "Lead request was already reviewed" },
        { status: 409 },
      );
    }
    return NextResponse.json({ request: claimed });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const remaining = await tx.lead.count({where:{...untouched,assignedAgentId:leadReq.agentId}});
    if (remaining) return "unfinished" as const;
    const agentTeams = leadReq.agent.teamMemberships.map(m=>m.teamId).filter(id=>!allowedTeamIds || allowedTeamIds.includes(id));
    const poolScope = {OR: [{assignedTeamId:{in:agentTeams}}, ...(!allowedTeamIds ? [{assignedTeamId:null}] : [])]};
    // Find eligible unassigned non-DNC leads (prioritize agent's preferred languages first)
    const preferredPool =
      leadReq.agent.preferredLanguages.length > 0
        ? await tx.lead.findMany({
            where: {
              assignedAgentId: null,
              ...poolScope,
              isDnc: false,
              allowCall: true,
              stage: "NEW", totalCallAttempts: 0, latestConnectivity:null,
              preferredLanguage: { in: leadReq.agent.preferredLanguages },
            },
            orderBy: [{ leadScore: "desc" }, { createdAt: "asc" }, {id:"asc"}],
            take: Math.min(20,leadReq.requestedCount),
            select: { id: true },
          })
        : [];

    const remainingNeeded = Math.min(20,leadReq.requestedCount) - preferredPool.length;
    const fallbackPool =
      remainingNeeded > 0
        ? await tx.lead.findMany({
            where: {
              assignedAgentId: null,
              ...poolScope,
              isDnc: false,
              allowCall: true,
              stage: "NEW", totalCallAttempts: 0, latestConnectivity:null,
              ...(preferredPool.length > 0
                ? { id: { notIn: preferredPool.map((p) => p.id) } }
                : {}),
            },
            orderBy: [{ leadScore: "desc" }, { createdAt: "asc" }, {id:"asc"}],
            take: remainingNeeded,
            select: { id: true },
          })
        : [];

    const pool = [...preferredPool, ...fallbackPool];

    const assignResult =
      pool.length > 0
        ? await allocate(tx, {
            allowedTeamIds, pool: "unassigned",
            leadIds: pool.map((l) => l.id),
            targetAgentId: leadReq.agentId,
            mode: "MANUAL",
            reason: `Approved agent lead request (${leadReq.id.slice(0, 8)})`,
            actorId: auth.actor.id,
          })
        : { assigned: [], skipped: [] };

    if (!assignResult.assigned.length) return null;
    const saved = await tx.leadRequest.update({
      where: { id: leadReq.id, status: "PENDING" },
      data: {
        assignedCount: assignResult.assigned.length,
        status: "APPROVED", reviewedById: auth.actor.id, reviewedAt: new Date(),
        reviewNote: parsed.data.reviewNote?.trim() || "Approved and auto-allocated",
      },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "LEAD_REQUEST_APPROVED",
        entityType: "LeadRequest",
        entityId: leadReq.id,
        summary: `Approved ${leadReq.agent.name}'s request: assigned ${assignResult.assigned.length} lead(s)`,
      },
      tx,
    );
    return saved;
  }, { isolationLevel: "Serializable", timeout: 30000 });

  if (updated === "unfinished") return NextResponse.json({error:"UNFINISHED", message:"This caller still has untouched students. Review again after the current batch."},{status:409});
  if (!updated) return NextResponse.json({error: "NO_CAPACITY", message: "No available leads or caller capacity. The request is still pending."}, {status: 409});
  return NextResponse.json({request: updated, assignedCount: updated.assignedCount});
}
