import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const availabilitySchema = z.object({
  status: z.enum(["ONLINE", "ON_BREAK", "OFFLINE"]),
  reason: z.string().max(120).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const user = await prisma.user.findUnique({
    where: { id: auth.actor.id },
    select: { availabilityStatus: true, availabilityUpdatedAt: true },
  });

  return NextResponse.json({
    status: user?.availabilityStatus ?? "OFFLINE",
    updatedAt: user?.availabilityUpdatedAt ?? null,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = availabilitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Invalid availability status" },
      { status: 400 },
    );
  }

  const now = new Date();
  const reason = parsed.data.reason?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    const openLog = await tx.agentPresenceLog.findFirst({
      where: { userId: auth.actor.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });

    if (openLog) {
      const durationSeconds = Math.max(
        0,
        Math.round((now.getTime() - openLog.startedAt.getTime()) / 1000),
      );
      await tx.agentPresenceLog.update({
        where: { id: openLog.id },
        data: { endedAt: now, durationSeconds },
      });
    }

    await tx.agentPresenceLog.create({
      data: {
        userId: auth.actor.id,
        status: parsed.data.status,
        reason,
        startedAt: now,
      },
    });

    const user = await tx.user.update({
      where: { id: auth.actor.id },
      data: {
        availabilityStatus: parsed.data.status,
        availabilityUpdatedAt: now,
      },
      select: { availabilityStatus: true, availabilityUpdatedAt: true },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "AGENT_AVAILABILITY_CHANGED",
        entityType: "User",
        entityId: auth.actor.id,
        summary: `Agent set availability to ${parsed.data.status}${reason ? ` (${reason})` : ""}`,
      },
      tx,
    );

    return user;
  });

  return NextResponse.json({
    status: updated.availabilityStatus,
    updatedAt: updated.availabilityUpdatedAt,
  });
}
