import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from "@/server/auth/jwt";
import { getAuthenticatedActor } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const actor = await getAuthenticatedActor(request);
  if (actor) {
    await prisma.userSession.updateMany({
      where: { id: actor.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog({
      actorId: actor.id,
      action: "AUTH_LOGOUT",
      entityType: "UserSession",
      entityId: actor.sessionId,
      summary: "User logged out and revoked session",
    });
  }

  const response = NextResponse.json({ ok: true });
  for (const name of [ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME]) {
    response.cookies.set(name, "", { httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "lax", path: "/", maxAge: 0 });
  }
  return response;
}
