import { NextRequest, NextResponse } from "next/server";
import { adminConfig, adminCookie, singleMode, trustedWrite, verifyAdmin } from "@/server/auth/single";

export async function middleware(request: NextRequest) {
  if (process.env.CRM_AUTH_MODE === "staff" && process.env.CRM_ORIGIN) {
    const path = request.nextUrl.pathname;
    // Allow server-to-server public enquiry intake authenticated via x-public-api-key
    if (path === "/api/v1/public/enquiries" && request.method === "POST" && request.headers.has("x-public-api-key")) {
      const response = NextResponse.next();
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
      return response;
    }
    if (path.startsWith("/api/v1/public/") || path.startsWith("/api/v1/webhooks/") || path === "/enquiry")
      return new NextResponse(null, { status: 404 });
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) &&
        request.headers.get("origin") !== process.env.CRM_ORIGIN)
      return NextResponse.json({ error: "ORIGIN" }, { status: 403 });
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }
  if (!singleMode()) return NextResponse.next();
  const config = adminConfig();
  if (!config) return new NextResponse("CRM configuration unavailable", { status: 503 });
  const path = request.nextUrl.pathname;
  const api = path.startsWith("/api/");
  const write = !["HEAD", "GET", "OPTIONS"].includes(request.method);
  if (write && !trustedWrite(request)) return NextResponse.json({ error: "ORIGIN" }, { status: 403 });
  if ((path.startsWith("/api/v1/auth/") && !["/api/v1/auth/me", "/api/v1/auth/availability"].includes(path)) ||
      path.startsWith("/api/v1/public/") || path.startsWith("/api/v1/webhooks/") ||
      (write && path.startsWith("/api/v1/users"))) {
    return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  }
  const login = new URL("/crm/login", config.origin);
  if (path === "/teams") return NextResponse.redirect(new URL("/crm", config.origin));
  if (["/login", "/change-password", "/enquiry"].includes(path)) return NextResponse.redirect(login);
  const open = ["/crm/login", "/api/auth/login", "/api/auth/logout", "/manifest.webmanifest", "/sw.js"];
  if (!open.includes(path) && !await verifyAdmin(request.cookies.get(adminCookie)?.value)) {
    return api ? NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 }) : NextResponse.redirect(login);
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = { matcher: ["/((?!_next/static/|_next/image|icons/|favicon.ico).*)"] };
