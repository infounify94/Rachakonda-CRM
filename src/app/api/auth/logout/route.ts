import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminCookie, cookieOptions, trustedWrite, verifyAdmin } from "@/server/auth/single";
import { writeAuditLog } from "@/server/modules/audit";

export async function POST(request: NextRequest) {
  if (!trustedWrite(request)) return NextResponse.json({ error: "ORIGIN" }, { status: 403 });
  const identity = await verifyAdmin(request.cookies.get(adminCookie)?.value);
  if (identity) await prisma.$transaction(async tx => {
    const result = await tx.userSession.updateMany({
      where: { id: identity.sid, userId: identity.sub, clientType: "single-admin", revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count) await writeAuditLog({ actorId: identity.sub, action: "AUTH_LOGOUT",
      entityType: "UserSession", entityId: identity.sid, summary: "Single admin signed out" }, tx);
  });
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(adminCookie, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
