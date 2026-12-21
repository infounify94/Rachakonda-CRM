import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashOpaqueToken, verifyPassword } from "@/server/auth/password";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_TTL_DAYS,
  signAccessToken,
} from "@/server/auth/jwt";
import { writeAuditLog } from "@/server/modules/audit";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(180),
  password: z.string().min(1),
  clientType: z.enum(["web", "android"]).optional().default("web"),
  deviceId: z.string().max(120).optional(),
  deviceName: z.string().max(120).optional(),
  appVersion: z.string().max(40).optional(),
  forceReplace: z.boolean().optional().default(false),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "VALIDATION_ERROR", message: "Email or username and password are required" },
        { status: 400 },
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const userAgent = request.headers.get("user-agent")?.slice(0, 250) ?? null;

    const user = email.includes("@")
      ? await prisma.user.findUnique({ where: { email } })
      : (await prisma.userIdentity.findUnique({
          where: { provider_providerUserId: { provider: "PASSWORD", providerUserId: email } },
          select: { user: true },
        }))?.user;
    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: "INVALID_CREDENTIALS", message: "Invalid email, username or password" },
        { status: 401 },
      );
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return NextResponse.json(
        {
          error: "ACCOUNT_LOCKED",
          message: `Account temporarily locked due to repeated failed attempts. Try again after ${user.lockedUntil.toISOString()}`,
        },
        { status: 423 },
      );
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      const nextFails = user.failedLoginAttempts + 1;
      const shouldLock = nextFails >= MAX_FAILED_ATTEMPTS;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextFails,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      });
      await writeAuditLog({
        actorId: user.id,
        action: shouldLock ? "AUTH_ACCOUNT_LOCKED" : "AUTH_LOGIN_FAILED",
        entityType: "User",
        entityId: user.id,
        summary: shouldLock
          ? `Account locked for ${LOCK_MINUTES}m after ${MAX_FAILED_ATTEMPTS} failed logins`
          : "Failed login attempt",
        ipAddress,
      });
      return NextResponse.json(
        { error: "INVALID_CREDENTIALS", message: "Invalid email, username or password" },
        { status: 401 },
      );
    }

    const deviceId = parsed.data.deviceId ?? request.headers.get("x-device-id");
    // NeoDove-style single-device session guard for Telecallers when a browser/app passes deviceId
    if (deviceId && user.role === "TELECALLER") {
      const otherSessions = await prisma.userSession.findMany({
        where: {
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          NOT: { deviceId },
        },
        select: { id: true, clientType: true, deviceName: true, lastUsedAt: true },
        orderBy: { lastUsedAt: "desc" },
      });
      if (otherSessions.length > 0 && !parsed.data.forceReplace) {
        return NextResponse.json(
          {
            error: "SESSION_ACTIVE_OTHER_DEVICE",
            message:
              "You are already logged in on another device. Continue to sign out the previous device and log in here?",
            activeDevice: otherSessions[0],
          },
          { status: 409 },
        );
      }
      if (otherSessions.length > 0 && parsed.data.forceReplace) {
        await prisma.userSession.updateMany({
          where: { id: { in: otherSessions.map((s) => s.id) } },
          data: { revokedAt: new Date() },
        });
      }
    }

    const refreshToken = generateOpaqueToken(40);
    const refreshTokenHash = hashOpaqueToken(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

    const session = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });

      const createdSession = await tx.userSession.create({
        data: {
          userId: user.id,
          refreshTokenHash,
          clientType: parsed.data.clientType,
          deviceId,
          deviceName: parsed.data.deviceName,
          appVersion: parsed.data.appVersion ?? request.headers.get("x-app-version"),
          ipAddress,
          userAgent,
          expiresAt,
        },
      });

      await writeAuditLog(
        {
          actorId: user.id,
          action: "AUTH_LOGIN_SUCCESS",
          entityType: "UserSession",
          entityId: createdSession.id,
          summary: `Logged in via ${parsed.data.clientType}`,
          ipAddress,
        },
        tx,
      );

      return createdSession;
    });

    const accessToken = await signAccessToken({
      sub: user.id,
      sid: session.id,
      role: user.role,
      email: user.email,
    });

    const response = NextResponse.json({
      ...(parsed.data.clientType === "android" ? { accessToken, refreshToken } : {}),
      expiresInSeconds: 900,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
      },
    });

    const secureCookie = process.env.NODE_ENV === "production";
    response.cookies.set(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: 60 * 15,
    });
    response.cookies.set(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: "/",
      maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "INTERNAL_ERROR", message: "Unable to process login" }, { status: 500 });
  }
}
