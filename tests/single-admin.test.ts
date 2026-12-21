import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { adminCookie, adminConfig, signAdmin, verifyAdmin } from "@/server/auth/single";

const origin = "https://crm.example.org";
const request = (path: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(origin + path, init);

describe("isolated single admin", () => {
  beforeEach(() => {
    vi.stubEnv("CRM_AUTH_MODE", "single");
    vi.stubEnv("CRM_ADMIN_EMAIL", "owner@example.org");
    vi.stubEnv("CRM_SESSION_SECRET", "a".repeat(64));
    vi.stubEnv("CRM_ADMIN_HASH_B64", btoa("$2b$12$" + "z".repeat(53)));
    vi.stubEnv("CRM_ORIGIN", origin);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

  it("rejects unsigned, changed and expired identities", async () => {
    vi.useFakeTimers();
    const token = await signAdmin("owner", "session");
    expect(await verifyAdmin(token)).toMatchObject({ sub: "owner", sid: "session" });
    expect(await verifyAdmin("bad")).toBeNull();
    expect(await verifyAdmin(token + "x")).toBeNull();
    vi.setSystemTime(Date.now() + 8 * 3600 * 1000);
    expect(await verifyAdmin(token)).toBeNull();
  });
  it("invalidates sessions on credential rotation and fails closed on bad config", async () => {
    const token = await signAdmin("owner", "session");
    vi.stubEnv("CRM_ADMIN_EMAIL", "new@example.org");
    expect(await verifyAdmin(token)).toBeNull();
    vi.stubEnv("CRM_SESSION_SECRET", "");
    expect(adminConfig()).toBeNull();
    expect((await middleware(request("/crm"))).status).toBe(503);
  });
  it("redirects anonymous pages and rejects anonymous API calls", async () => {
    expect((await middleware(request("/crm"))).headers.get("location")).toBe(origin + "/crm/login");
    expect((await middleware(request("/api/v1/leads"))).status).toBe(401);
    const cookie = adminCookie + "=" + await signAdmin("owner", "session");
    expect((await middleware(request("/crm", { headers: { cookie } }))).status).toBe(200);
  });
  it("rejects sibling-site writes and disabled auth or intake endpoints", async () => {
    const post = { method: "POST", headers: { origin } };
    for (const path of ["auth/login", "auth/refresh", "auth/reset-password", "users", "public/enquiries"]) {
      expect((await middleware(request("/api/v1/" + path, post))).status).toBe(404);
    }
    expect((await middleware(request("/api/auth/login", post))).status).toBe(200);
    for (const from of ["https://example.org", "null"]) {
      expect((await middleware(request("/api/auth/logout", { method: "POST", headers: { origin: from } }))).status).toBe(403);
    }
  });
  it("protects staff writes and disables public intake on the hosted CRM", async () => {
    vi.stubEnv("CRM_AUTH_MODE", "staff");
    expect((await middleware(request("/api/v1/users", {method:"POST"}))).status).toBe(403);
    expect((await middleware(request("/api/v1/public/courses"))).status).toBe(404);
    expect((await middleware(request("/api/v1/auth/login", {method:"POST",headers:{origin}}))).status).toBe(200);
  });
  it("leaves the existing staff deployment unchanged", async () => {
    vi.stubEnv("CRM_ORIGIN", "");
    vi.stubEnv("CRM_AUTH_MODE", "staff");
    expect((await middleware(request("/api/v1/auth/login"))).status).toBe(200);
    expect(adminConfig()).toBeNull();
  });
});
