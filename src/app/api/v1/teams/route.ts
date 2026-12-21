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

  const teams = await prisma.team.findMany({
    where: ["ADMIN","SUPER_ADMIN"].includes(auth.actor.role) ? {} : {id:{in:[...auth.actor.teamIds,...auth.actor.ledTeamIds]}},
    include: {
      leadUser: { select: { id: true, name: true, email: true } },
      members: {
        include: { user: { select: { id: true, name: true, role: true, isActive: true } } },
      },
      _count: { select: { assignedLeads: true } },
    },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({ teams });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "users:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = createTeamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid team data" }, { status: 400 });
  }

  if (parsed.data.leadUserId && !await prisma.user.findFirst({where:{id:parsed.data.leadUserId,isActive:true,role:"SUPERVISOR"}})) {
    return NextResponse.json({error:"INVALID_SUPERVISOR",message:"Choose an active supervisor."},{status:400});
  }
  if (await prisma.team.findUnique({where:{name:parsed.data.name}})) {
    return NextResponse.json({error:"DUPLICATE_TEAM",message:"This team name already exists."},{status:409});
  }
  const team = await prisma.$transaction(async (tx) => {
    const created = await tx.team.create({
      data: {
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        leadUserId: parsed.data.leadUserId ?? null,
      },
    });
    if (parsed.data.leadUserId) {
      await tx.teamMember.upsert({
        where: { teamId_userId: { teamId: created.id, userId: parsed.data.leadUserId } },
        update: {},
        create: { teamId: created.id, userId: parsed.data.leadUserId },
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
  const auth = await requireApiAuth(request, { permission: "users:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = patchTeamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid team update payload" }, { status: 400 });
  }

  const existing = await prisma.team.findUnique({ where: { id: parsed.data.teamId } });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Team not found" }, { status: 404 });
  }

  if (parsed.data.leadUserId) {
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
        ...(parsed.data.leadUserId !== undefined ? { leadUserId: parsed.data.leadUserId } : {}),
      },
    });
    if (parsed.data.leadUserId) {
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
