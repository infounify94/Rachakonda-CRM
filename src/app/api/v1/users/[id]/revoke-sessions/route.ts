import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "users:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: targetUserId } = await context.params;
  const target = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!target) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Staff account not found" }, { status: 404 });
  }
  if (target.role === "SUPER_ADMIN" && auth.actor.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only Super Admin can revoke Super Admin sessions" },
      { status: 403 },
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.userSession.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "ADMIN_REVOKED_SESSIONS",
        entityType: "User",
        entityId: targetUserId,
        summary: `Revoked ${updated.count} active web/Android sessions for ${target.email}`,
      },
      tx,
    );
    return updated;
  });

  return NextResponse.json({ ok: true, revokedCount: result.count });
}
