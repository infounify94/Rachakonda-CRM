import {reserveOrTeam} from "@/server/auth/rbac";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { assignLeadsTransactionally } from "@/server/modules/assignments/assignment-engine";

const assignSchema = z.object({
  priorityHandoff: z.boolean().default(false),
  dryRun: z.boolean().default(false),
  pool: z.enum(["unassigned", "owned"]).optional(),
  teamId: z.string().uuid().optional(),
  leadIds: z.array(z.string().uuid()).min(1).max(200),
  targetAgentId: z.string().uuid().optional().nullable(),
  mode: z
    .enum([
      "MANUAL",
      "ROUND_ROBIN",
      "COURSE_BASED",
      "LANGUAGE_BASED",
      "WORKLOAD_BASED",
      "SUPERVISOR_REASSIGN",
    ])
    .default("ROUND_ROBIN"),
  reason: z.string().min(2).max(255).default("Operational lead assignment"),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  if (parsed.data.mode === "MANUAL" && !parsed.data.targetAgentId) {
    return NextResponse.json(
      { error: "AGENT_REQUIRED", message: "Select a target agent for manual assignment" },
      { status: 400 },
    );
  }

  if(parsed.data.priorityHandoff) {
    if(!["SUPER_ADMIN","SUPERVISOR"].includes(auth.actor.role)) return NextResponse.json({message:"Super Admin access required."},{status:403});
    if(parsed.data.pool!=="owned" || parsed.data.mode!=="MANUAL" || parsed.data.leadIds.length!==1 ||
        parsed.data.reason.trim().length<8 || ["Daily allocation batch","Operational lead assignment"].includes(parsed.data.reason.trim()))
      return NextResponse.json({message:"Select one student and a new caller, then explain the handoff in at least 8 characters."},{status:400});
  }

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const scopeWhere =
    isSupervisor && parsed.data.pool === "unassigned"
      ? reserveOrTeam(auth.actor)
    : buildLeadScopeWhere(auth.actor);
  const permitted = await prisma.lead.findMany({
    where: { AND: [scopeWhere, { id: { in: parsed.data.leadIds } }] },
    select: { id: true },
  });
  if (permitted.length === 0) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "No permitted leads matched the assignment request" },
      { status: 404 },
    );
  }

  const result = await assignLeadsTransactionally({
    dryRun: parsed.data.dryRun,
    priorityHandoff: parsed.data.priorityHandoff,
    pool: parsed.data.pool,
    teamId: parsed.data.teamId,
    allowedTeamIds: auth.actor.role === "SUPERVISOR" ? (parsed.data.priorityHandoff ? auth.actor.ledTeamIds : [...auth.actor.teamIds, ...auth.actor.ledTeamIds]) : undefined,
    leadIds: permitted.map((l) => l.id),
    targetAgentId: parsed.data.targetAgentId,
    mode: parsed.data.mode,
    reason: parsed.data.reason,
    actorId: auth.actor.id,
  });

  return NextResponse.json(result);
}
