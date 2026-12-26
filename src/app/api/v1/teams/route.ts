import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().max(255).optional().nullable(),
  leadUserId: z.string().uuid().optional().nullable(),
});

const patchTeamSchema = z.object({
  teamId: z.string().uuid(),
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().max(255).optional().nullable(),
  leadUserId: z.string().uuid().nullable().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  if (!["ADMIN","SUPER_ADMIN","SUPERVISOR","COUNSELLOR"].includes(auth.actor.role)) {
    return NextResponse.json({error:"FORBIDDEN"}, {status:403});
  }

  const teams = await prisma.team.findMany({
    where: ["ADMIN","SUPER_ADMIN","COUNSELLOR"].includes(auth.actor.role) ? {} : {id:{in:[...auth.actor.teamIds,...auth.actor.ledTeamIds]}},
    include: {
      leadUser: { select: { id: true, name: true, email: true } },
      members: {
        ...(auth.actor.role==="COUNSELLOR"?{where:{user:{role:{not:"SUPER_ADMIN" as const}}}}:{}),
        include: { user: { select: { id: true, name: true, role: true, isActive: true } } },
      },
      _count: { select: { assignedLeads: true } },
    },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ teams });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const isAdmin = ["SUPER_ADMIN", "ADMIN"].includes(auth.actor.role);
  if (!isAdmin && !isSupervisor) {
    return NextResponse.json({ error: "FORBIDDEN", message: "You do not have permission to create teams" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createTeamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid team data" }, { status: 400 });
  }

  // Supervisors automatically lead the team they create.
  const targetLeadId = isSupervisor ? auth.actor.id : (parsed.data.leadUserId ?? null);

  if (!isSupervisor && targetLeadId && !await prisma.user.findFirst({ where: { id: targetLeadId, isActive: true, role: "SUPERVISOR" } })) {
    return NextResponse.json({ error: "INVALID_SUPERVISOR", message: "Choose an active supervisor." }, { status: 400 });
  }
  if (await prisma.team.findUnique({ where: { name: parsed.data.name } })) {
    return NextResponse.json({ error: "DUPLICATE_TEAM", message: "This team name already exists." }, { status: 409 });
  }
  const team = await prisma.$transaction(async (tx) => {
    const created = await tx.team.create({
      data: {
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        leadUserId: targetLeadId,
      },
    });
    if (targetLeadId) {
      await tx.teamMember.upsert({
        where: { teamId_userId: { teamId: created.id, userId: targetLeadId } },
        update: {},
        create: { teamId: created.id, userId: targetLeadId },
      });
    }
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "TEAM_CREATED",
        entityType: "Team",
        entityId: created.id,
        summary: `Created team ${created.name}`,
      },
      tx,
    );
    return created;
  });

  return NextResponse.json({ team }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const isAdmin = ["SUPER_ADMIN", "ADMIN"].includes(auth.actor.role);
  if (!isAdmin && !isSupervisor) {
    return NextResponse.json({ error: "FORBIDDEN", message: "You do not have permission to update teams" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchTeamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid team update payload" }, { status: 400 });
  }

  const existing = await prisma.team.findUnique({ where: { id: parsed.data.teamId } });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Team not found" }, { status: 404 });
  }

  if (isSupervisor && existing.leadUserId !== auth.actor.id) {
    return NextResponse.json({ error: "FORBIDDEN", message: "Team Leads can only edit teams they lead." }, { status: 403 });
  }
  if (isSupervisor && parsed.data.leadUserId !== undefined && parsed.data.leadUserId !== auth.actor.id) {
    return NextResponse.json({ error: "FORBIDDEN", message: "Only Admin can reassign team leadership." }, { status: 403 });
  }

  if (!isSupervisor && parsed.data.leadUserId) {
    const validSup = await prisma.user.findFirst({
      where: { id: parsed.data.leadUserId, isActive: true, role: "SUPERVISOR" },
    });
    if (!validSup) {
      return NextResponse.json({ error: "INVALID_SUPERVISOR", message: "Choose an active supervisor." }, { status: 400 });
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const team = await tx.team.update({
      where: { id: parsed.data.teamId },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description?.trim() || null } : {}),
        ...(!isSupervisor && parsed.data.leadUserId !== undefined ? { leadUserId: parsed.data.leadUserId } : {}),
      },
    });
    if (!isSupervisor && parsed.data.leadUserId) {
      await tx.teamMember.upsert({
        where: { teamId_userId: { teamId: team.id, userId: parsed.data.leadUserId } },
        update: {},
        create: { teamId: team.id, userId: parsed.data.leadUserId },
      });
    }
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "TEAM_UPDATED",
        entityType: "Team",
        entityId: team.id,
        summary: `Updated team ${team.name}`,
      },
      tx,
    );
    return team;
  });

  return NextResponse.json({ team: updated });
}
