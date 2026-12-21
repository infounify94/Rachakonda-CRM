import { adminCookie, singleMode, trustedWrite, verifyAdmin } from "./single";
import type { Prisma, UserRole } from "@prisma/client";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "./jwt";

export interface AuthenticatedActor {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
  teamIds: string[];
  ledTeamIds: string[];
}

export type Permission =
  | "leads:read_all"
  | "leads:read_team"
  | "leads:read_assigned"
  | "leads:create"
  | "leads:import"
  | "leads:assign"
  | "leads:export"
  | "leads:delete"
  | "leads:unmasked_phone"
  | "calls:execute"
  | "followups:manage"
  | "users:manage"
  | "users:reset_password"
  | "settings:manage"
  | "audit:read";

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  SUPER_ADMIN: [
    "leads:read_all",
    "leads:create",
    "leads:import",
    "leads:assign",
    "leads:export",
    "leads:delete",
    "leads:unmasked_phone",
    "calls:execute",
    "followups:manage",
    "users:manage",
    "users:reset_password",
    "settings:manage",
    "audit:read",
  ],
  ADMIN: [
    "leads:read_all",
    "leads:create",
    "leads:import",
    "leads:assign",
    "leads:export",
    "leads:unmasked_phone",
    "calls:execute",
    "followups:manage",
    "users:manage",
    "users:reset_password",
    "settings:manage",
    "audit:read",
  ],
  SUPERVISOR: [
    "leads:read_team",
    "leads:create",
    "leads:assign",
    "leads:unmasked_phone",
    "calls:execute",
    "followups:manage",
    "audit:read",
  ],
  TELECALLER: ["leads:read_assigned", "leads:unmasked_phone", "calls:execute", "followups:manage"],
  COUNSELLOR: ["leads:read_all", "leads:unmasked_phone", "calls:execute", "followups:manage"],
  MARKETING: ["leads:read_all"], // Note: Marketing sees aggregate / masked phones only!
  AUDITOR: ["leads:read_all", "audit:read"], // Masked phones by default
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function isAdminRole(role: UserRole): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

/**
 * Builds the Prisma `where` clause enforcing server-side data isolation for leads.
 */
export function buildLeadScopeWhere(actor: AuthenticatedActor): Prisma.LeadWhereInput {
  if (hasPermission(actor.role, "leads:read_all")) {
    return {};
  }
  if (hasPermission(actor.role, "leads:read_team")) {
    const teamPool = Array.from(new Set([...actor.teamIds, ...actor.ledTeamIds]));
    return {
      OR: [
        { assignedAgentId: actor.id },
        ...(teamPool.length > 0 ? [{ assignedTeamId: { in: teamPool } }] : []),
      ],
    };
  }
  // TELECALLER sees only leads currently assigned to them
  return { assignedAgentId: actor.id };
}

/**
 * Extracts and verifies the authenticated actor from Authorization Bearer header (Android)
 * or HTTP-only cookie (Web), and checks that the session has not been revoked in PostgreSQL.
 */
export async function getAuthenticatedActor(request?: Request): Promise<AuthenticatedActor | null> {
  let token: string | undefined;

  const single = singleMode();
  if (request && !single) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      token = authHeader.slice(7).trim();
    }
  }

  if (!token) {
    const cookieStore = await cookies();
    token = cookieStore.get(single ? adminCookie : ACCESS_COOKIE_NAME)?.value;
  }

  if (!token) return null;

  const payload = single ? await verifyAdmin(token) : await verifyAccessToken(token);
  if (!payload) return null;

  const session = await prisma.userSession.findUnique({
    where: { id: payload.sid },
    include: {
      user: {
        include: {
          teamMemberships: { select: { teamId: true } },
          ledTeams: { select: { id: true } },
        },
      },
    },
  });

  if (
    !session ||
    session.userId !== payload.sub ||
    (single && (session.clientType !== "single-admin" || session.user.email !== payload.email ||
      session.user.role !== "SUPER_ADMIN" || session.user.mustChangePassword)) ||
    session.revokedAt !== null ||
    session.expiresAt < new Date() ||
    !session.user.isActive
  ) {
    return null;
  }

  return {
    id: session.user.id,
    sessionId: session.id,
    name: session.user.name,
    email: session.user.email,
    role: session.user.role,
    mustChangePassword: session.user.mustChangePassword,
    teamIds: session.user.teamMemberships.map((m) => m.teamId),
    ledTeamIds: session.user.ledTeams.map((t) => t.id),
  };
}

export interface AuthGuardOptions {
  permission?: Permission;
  allowPasswordRotationPending?: boolean;
}

export async function requireApiAuth(
  request: Request,
  options: AuthGuardOptions = {},
): Promise<{ actor: AuthenticatedActor } | { errorResponse: NextResponse }> {
  if (singleMode() && !["GET", "HEAD"].includes(request.method) &&
      (!trustedWrite(request) || new URL(request.url).pathname.startsWith("/api/v1/users"))) {
    return { errorResponse: NextResponse.json({ error: "FORBIDDEN" }, { status: 403 }) };
  }
  const actor = await getAuthenticatedActor(request);
  if (!actor) {
    return {
      errorResponse: NextResponse.json(
        { error: "UNAUTHORIZED", message: "Authentication required or session revoked" },
        { status: 401 },
      ),
    };
  }

  if (!options.allowPasswordRotationPending && actor.mustChangePassword) {
    return {
      errorResponse: NextResponse.json(
        { error: "PASSWORD_CHANGE_REQUIRED", message: "Please update your temporary password first" },
        { status: 403 },
      ),
    };
  }

  if (options.permission && !hasPermission(actor.role, options.permission)) {
    return {
      errorResponse: NextResponse.json(
        { error: "FORBIDDEN", message: "You do not have permission for this action" },
        { status: 403 },
      ),
    };
  }

  return { actor };
}
