import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[a-z]/, "Include at least one lowercase letter")
    .regex(/[0-9!@#$%^&*]/, "Include at least one digit or symbol"),
});

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const auth = await requireApiAuth(request, { allowPasswordRotationPending: true });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid password format",
      },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({ where: { id: auth.actor.id } });
  if (!user) {
    return NextResponse.json({ error: "NOT_FOUND", message: "User not found" }, { status: 404 });
  }

  const matches = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!matches) {
    return NextResponse.json(
      { error: "INVALID_PASSWORD", message: "Current password is incorrect" },
      { status: 400 },
    );
  }

  if (parsed.data.currentPassword === parsed.data.newPassword || Buffer.byteLength(parsed.data.newPassword) > 72) {
    return NextResponse.json({ message: "Choose a different password of up to 72 bytes." }, { status: 400 });
  }
  const newHash = await hashPassword(parsed.data.newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        mustChangePassword: false,
      },
    });
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() },
    });
    // Revoke other active sessions so old compromised devices are signed out
    await tx.userSession.updateMany({
      where: { userId: user.id, id: { not: auth.actor.sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(
      {
        actorId: user.id,
        action: "AUTH_PASSWORD_CHANGED",
        entityType: "User",
        entityId: user.id,
        summary: "User updated password and rotated active sessions",
      },
      tx,
    );
  });

  return NextResponse.json({ ok: true, mustChangePassword: false });
}
