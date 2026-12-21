import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashOpaqueToken, verifyPassword } from "@/server/auth/password";
import { adminConfig, adminCookie, cookieOptions, sessionSeconds, signAdmin, trustedWrite } from "@/server/auth/single";
import { writeAuditLog } from "@/server/modules/audit";

// A single PM2 instance sits behind the Cloudflare rate limit. Bound bcrypt work
// even when the edge rule is absent or a client rotates addresses.
let windowStart = 0;
let attempts = 0;
let active = 0;
const failure = (status: number, message: string) => NextResponse.json({ message }, { status });

export async function POST(request: Request) {
  const config = adminConfig();
  if (!config) return failure(404, "Unavailable");
  if (!trustedWrite(request)) return failure(403, "Invalid origin");
  const size = Number(request.headers.get("content-length"));
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body || size > 2048)
    return failure(400, "Invalid request");
  if (Date.now() - windowStart >= 60000) {
    attempts = 0;
    windowStart = Date.now();
  }
  if (active >= 2 || ++attempts > 12) return failure(429, "Please wait a minute before trying again.");
  active++;
  try {
    const reader = request.body.getReader();
    let bytes = 0;
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2048) {
        await reader.cancel();
        return failure(413, "Request too large");
      }
      chunks.push(value);
    }
    const body = await new Response(Buffer.concat(chunks).toString()).json().catch(() => null);
    const deny = () => failure(401, "Invalid email or password.");
    if (typeof body?.email !== "string" || typeof body.password !== "string" ||
        Buffer.byteLength(body.password) > 72 || !body.password) return deny();
    const correct = await verifyPassword(body.password, config.hash);
    if (!correct || body.email.trim().toLowerCase() !== config.email) return deny();
    const user = await prisma.user.findUnique({ where: { email: config.email } });
    if (!user?.isActive || user.role !== "SUPER_ADMIN" || user.mustChangePassword) return deny();
    const session = await prisma.$transaction(async tx => {
      const row = await tx.userSession.create({ data: {
        userId: user.id, clientType: "single-admin",
        refreshTokenHash: hashOpaqueToken(generateOpaqueToken()),
        expiresAt: new Date(Date.now() + sessionSeconds * 1000),
      } });
      await writeAuditLog({ actorId: user.id, action: "AUTH_LOGIN", entityType: "UserSession",
        entityId: row.id, summary: "Single admin signed in" }, tx);
      return row;
    });
    const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(adminCookie, await signAdmin(user.id, session.id),
      { ...cookieOptions, maxAge: sessionSeconds });
    return response;
  } finally {
    active--;
  }
}
