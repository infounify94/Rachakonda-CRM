import { SignJWT, jwtVerify } from "jose";
import type { UserRole } from "@prisma/client";

const ACCESS_TTL = "15m";
export const REFRESH_TTL_DAYS = 14;
const cookiePrefix = process.env.NODE_ENV === "production" && process.env.CRM_AUTH_MODE === "staff" ? "__Host-" : "";
export const ACCESS_COOKIE_NAME = cookiePrefix + "crm_access_token";
export const REFRESH_COOKIE_NAME = cookiePrefix + "crm_refresh_token";

export interface AccessTokenPayload {
  sub: string; // userId
  sid: string; // sessionId
  role: UserRole;
  email: string;
}

function getAccessSecret(): Uint8Array {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || secret.length < 24) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_ACCESS_SECRET must be configured with at least 24 characters in production");
    }
    return new TextEncoder().encode("dev-access-secret-change-in-production-32chars");
  }
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({
    sid: payload.sid,
    role: payload.role,
    email: payload.email,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TTL)
    .sign(getAccessSecret());
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getAccessSecret());
    if (!payload.sub || typeof payload.sid !== "string" || typeof payload.role !== "string") {
      return null;
    }
    return {
      sub: payload.sub,
      sid: payload.sid,
      role: payload.role as UserRole,
      email: typeof payload.email === "string" ? payload.email : "",
    };
  } catch {
    return null;
  }
}
