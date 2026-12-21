import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashOpaqueToken, hashPassword } from "@/server/auth/password";
import { writeAuditLog } from "@/server/modules/audit";

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[a-z]/, "Include at least one lowercase letter")
    .regex(/[0-9!@#$%^&*]/, "Include at least one digit or symbol"),
});

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const body = await request.json().catch(() => null);
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }

  const tokenHash = hashOpaqueToken(parsed.data.token.trim());
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!record || record.usedAt !== null || record.expiresAt < new Date() || !record.user.isActive) {
    return NextResponse.json(
      { error: "INVALID_OR_EXPIRED_TOKEN", message: "Reset token is invalid or expired" },
      { status: 400 },
    );
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  const consumed = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return false;
    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash: newHash,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await tx.userSession.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(
      {
        actorId: record.userId,
        action: "AUTH_PASSWORD_RESET_COMPLETED",
        entityType: "User",
        entityId: record.userId,
        summary: "Password reset via one-time token; all sessions revoked",
      },
      tx,
    );
    return true;
  });

  if (!consumed) {
    return NextResponse.json(
      { error: "INVALID_OR_EXPIRED_TOKEN", message: "Reset token is invalid or expired" },
      { status: 400 },
    );
  }

  return NextResponse.json({ ok: true });
}
