import { SignJWT } from "jose/jwt/sign";
import { jwtVerify } from "jose/jwt/verify";

// The existing staff installation stays independent from the single-admin instance.
export const singleMode = () => process.env.CRM_AUTH_MODE === "single";
export const sessionSeconds = 8 * 60 * 60;
export const adminCookie = "__Host-rs-crm";
export const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export function adminConfig() {
  const origin = process.env.CRM_ORIGIN ?? "";
  const email = process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const secret = process.env.CRM_SESSION_SECRET ?? "";
  const encoded = process.env.CRM_ADMIN_HASH_B64 ?? "";
  if (!singleMode() || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin) ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[a-f0-9]{64}$/.test(secret) ||
      !/^[A-Za-z0-9+/]{80}$/.test(encoded)) return null;
  const hash = atob(encoded);
  if (!/^\$2[aby]\$1[2-4]\$[./A-Za-z0-9]{53}$/.test(hash)) return null;
  // Rotating any credential invalidates outstanding signatures.
  const key = new TextEncoder().encode([secret, email, hash].join(":"));
  return { email, origin, hash, key };
}

export function trustedWrite(request: Request) {
  const config = adminConfig();
  return !!config && request.headers.get("origin") === config.origin;
}

export async function signAdmin(sub: string, sid: string) {
  const config = adminConfig();
  if (!config) throw new Error("Missing CRM admin configuration");
  return new SignJWT({ sid }).setProtectedHeader({ alg: "HS256" })
    .setSubject(sub).setIssuer(config.origin).setAudience("rs-admin")
    .setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000) + sessionSeconds)
    .sign(config.key);
}

export async function verifyAdmin(token?: string) {
  const config = adminConfig();
  if (!config || !token) return null;
  try {
    const { payload } = await jwtVerify(token, config.key, {
      algorithms: ["HS256"], issuer: config.origin, audience: "rs-admin",
      requiredClaims: ["sub", "sid", "iat", "exp"], maxTokenAge: sessionSeconds,
    });
    if (!payload.sub || typeof payload.sid !== "string") return null;
    return { sub: payload.sub, sid: payload.sid, email: config.email };
  } catch {
    return null;
  }
}
