import { untouched } from "@/server/modules/calls/queue";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";



const createLeadRequestSchema = z.object({
  requestedCount: z.union([z.literal(10), z.literal(20)]),
  reason: z.string().max(255).optional(),
});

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
  return prisma.$transaction(async tx => {
    const agentId = auth.actor.id;
    // Serialize simultaneous requests from multiple tabs for this caller.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${agentId}::uuid FOR UPDATE`;
    const pending = await tx.leadRequest.findFirst({where:{agentId,status:"PENDING"}});
    if (pending) return NextResponse.json({error:"REQUEST_ALREADY_PENDING",message:"Your previous request is awaiting review."},{status:409});
    const untouchedCount = await tx.lead.count({where:{...untouched,assignedAgentId:agentId}});
    if (untouchedCount) return NextResponse.json({error:"PENDING_QUEUE_TOO_HIGH",message:`Save outcomes for the remaining ${untouchedCount} students first.`},{status:409});
    const reqRecord = await tx.leadRequest.create({
      data: {
        agentId: auth.actor.id,
        requestedCount: parsed.data.requestedCount,
        pendingAtRequest: untouchedCount,
        reason: parsed.data.reason?.trim() || "Ready for next batch",
      },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "LEAD_BATCH_REQUESTED",
        entityType: "LeadRequest",
        entityId: reqRecord.id,
        summary: `Agent requested ${parsed.data.requestedCount} more leads (untouched: ${untouchedCount})`,
      },
      tx,
    );

    return NextResponse.json({request:reqRecord},{status:201});
  });
}
