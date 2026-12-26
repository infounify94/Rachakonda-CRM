import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  generateOpaqueToken,
  generateTemporaryPassword,
  hashOpaqueToken,
  hashPassword,
} from "@/server/auth/password";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const resetRequestSchema = z.object({
  mode: z.enum(["temporary_password", "one_time_token"]).default("temporary_password"),
  customPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[a-z]/, "Include at least one lowercase letter")
    .regex(/[0-9!@#$%^&*]/, "Include at least one digit or symbol")
    .refine((v) => Buffer.byteLength(v) <= 72, "Password must be 72 bytes or fewer")
    .optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const isAdmin = ["SUPER_ADMIN", "ADMIN"].includes(auth.actor.role);
  if (!isAdmin && !isSupervisor) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "You do not have permission to reset passwords" },
      { status: 403 },
    );
  }

  const { id: targetUserId } = await context.params;
  const target = await prisma.user.findUnique({
    where: { id: targetUserId,deletedAt:null },
    include: { teamMemberships: { select: { teamId: true } } },
  });
  if (!target) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Staff account not found" }, { status: 404 });
  }
  if (isSupervisor) {
    const ownTeams = new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]);
    const inOwnTeam = target.teamMemberships.some((m) => ownTeams.has(m.teamId));
    if (target.role !== "TELECALLER" || !inOwnTeam) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: "Team Leads can only reset passwords for Telecallers in their own team." },
        { status: 403 },
      );
    }
  }
  if (target.role === "SUPER_ADMIN" && auth.actor.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only Super Admin can reset a Super Admin password" },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = resetRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid password format" },
      { status: 400 },
    );
  }
  const mode = parsed.data.mode;

  if (mode === "one_time_token") {
    const rawToken = generateOpaqueToken(24);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60_000);

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: target.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: target.id,
          tokenHash,
          issuedById: auth.actor.id,
          expiresAt,
        },
      });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          action: "ADMIN_ISSUED_RESET_TOKEN",
          entityType: "User",
          entityId: target.id,
          summary: `Issued 30-min password reset token for ${target.email}`,
        },
        tx,
      );
    });

    return NextResponse.json({
      mode,
      resetToken: rawToken,
      expiresAt: expiresAt.toISOString(),
    });
  }

  const tempPassword = parsed.data.customPassword || generateTemporaryPassword();
  const passwordHash = await hashPassword(tempPassword);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: target.id, usedAt: null }, data: { usedAt: new Date() },
    });
    await tx.user.update({
      where: { id: target.id,deletedAt:null },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await tx.userSession.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "ADMIN_RESET_PASSWORD",
        entityType: "User",
        entityId: target.id,
        summary: `Admin set temporary password and revoked active sessions for ${target.email}`,
      },
      tx,
    );
  });

  return NextResponse.json({
    mode: "temporary_password",
    temporaryPassword: tempPassword,
    mustChangePassword: true,
  });
}
