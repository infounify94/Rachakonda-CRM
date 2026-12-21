import { singleMode } from "@/server/auth/single";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashOpaqueToken } from "@/server/auth/password";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_TTL_DAYS,
  signAccessToken,
} from "@/server/auth/jwt";

const refreshSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = refreshSchema.safeParse(body);
    const cookieStore = await cookies();
    const rawToken =
      (parsed.success ? parsed.data.refreshToken : undefined) ??
      cookieStore.get(REFRESH_COOKIE_NAME)?.value;

    if (!rawToken) {
      return NextResponse.json(
        { error: "UNAUTHORIZED", message: "Refresh token missing" },
        { status: 401 },
      );
    }

    const tokenHash = hashOpaqueToken(rawToken);
    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      !session.user.isActive
    ) {
      return NextResponse.json(
        { error: "SESSION_REVOKED", message: "Session expired or revoked by administrator" },
        { status: 401 },
      );
    }

    const nextRefreshToken = generateOpaqueToken(40);
    const nextRefreshHash = hashOpaqueToken(nextRefreshToken);
    const nextExpiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

    await prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: nextRefreshHash,
        expiresAt: nextExpiresAt,
        lastUsedAt: new Date(),
      },
    });

    const accessToken = await signAccessToken({
      sub: session.user.id,
      sid: session.id,
      role: session.user.role,
      email: session.user.email,
    });

    const response = NextResponse.json({
      ...(session.clientType === "android" ? { accessToken, refreshToken: nextRefreshToken } : {}),
      expiresInSeconds: 900,
    });

    const secureCookie = process.env.NODE_ENV === "production";
    response.cookies.set(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: 60 * 15,
    });
    response.cookies.set(REFRESH_COOKIE_NAME, nextRefreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    console.error("Refresh error:", error);
    return NextResponse.json({ error: "INTERNAL_ERROR", message: "Unable to refresh session" }, { status: 500 });
  }
}
