import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { normalizeDistrictKey } from "@/lib/district-normalize";

export const dynamic = "force-dynamic";

interface RawDistrictRow {
  raw_district: string | null;
  total: number;
  unassigned: number;
  assigned: number;
  flagged_delete: number;
  has_extra_fields: number;
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const isTelecaller = auth.actor.role === "TELECALLER";
  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const isAdmin = auth.actor.role === "SUPER_ADMIN" || auth.actor.role === "ADMIN";
  if (!isTelecaller && !isSupervisor && !isAdmin) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "You do not have permission to view district counts." },
      { status: 403 },
    );
  }

  const teamIds = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));

  // Telecallers see ONLY aggregate unassigned district counts matching auto-assign eligibility (zero PII).
  // Supervisors see the shared unassigned pool + leads in their own teams.
  // Admins / Super Admins see full counts across the database.
  const rows = isTelecaller
    ? await prisma.$queryRaw<RawDistrictRow[]>`
        SELECT
          NULLIF(TRIM(COALESCE(district, '')), '') AS raw_district,
          0::int AS total,
          COUNT(*)::int AS unassigned,
          0::int AS assigned,
          0::int AS flagged_delete,
          0::int AS has_extra_fields
        FROM leads
        WHERE assigned_agent_id IS NULL
          AND is_dnc = false
          AND allow_call = true
          AND stage = 'NEW'
          AND total_call_attempts = 0
          AND latest_connectivity IS NULL
          AND (custom_fields IS NULL OR NOT (custom_fields ? 'deletionFlag'))
          AND (assigned_team_id IS NULL OR assigned_team_id = ANY(${teamIds}::uuid[]))
        GROUP BY 1
      `
    : isSupervisor
    ? await prisma.$queryRaw<RawDistrictRow[]>`
        SELECT
          NULLIF(TRIM(COALESCE(district, '')), '') AS raw_district,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (
            WHERE assigned_agent_id IS NULL
              AND is_dnc = false
              AND allow_call = true
              AND stage NOT IN ('ADMITTED', 'CLOSED_NOT_CONVERTED')
              AND (assigned_team_id IS NULL OR assigned_team_id = ANY(${teamIds}::uuid[]))
          )::int AS unassigned,
          COUNT(*) FILTER (
            WHERE assigned_agent_id IS NOT NULL
              AND assigned_team_id = ANY(${teamIds}::uuid[])
          )::int AS assigned,
          COUNT(*) FILTER (
            WHERE (custom_fields->'deletionFlag'->>'requestedAt') IS NOT NULL
              AND (assigned_team_id IS NULL OR assigned_team_id = ANY(${teamIds}::uuid[]))
          )::int AS flagged_delete,
          COUNT(*) FILTER (
            WHERE custom_fields IS NOT NULL AND custom_fields <> '{}'::jsonb
              AND (assigned_team_id IS NULL OR assigned_team_id = ANY(${teamIds}::uuid[]))
          )::int AS has_extra_fields
        FROM leads
        WHERE (assigned_team_id IS NULL AND assigned_agent_id IS NULL)
           OR assigned_team_id = ANY(${teamIds}::uuid[])
        GROUP BY 1
      `
    : await prisma.$queryRaw<RawDistrictRow[]>`
        SELECT
          NULLIF(TRIM(COALESCE(district, '')), '') AS raw_district,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (
            WHERE assigned_agent_id IS NULL
              AND is_dnc = false
              AND allow_call = true
              AND stage NOT IN ('ADMITTED', 'CLOSED_NOT_CONVERTED')
          )::int AS unassigned,
          COUNT(*) FILTER (WHERE assigned_agent_id IS NOT NULL)::int AS assigned,
          COUNT(*) FILTER (
            WHERE (custom_fields->'deletionFlag'->>'requestedAt') IS NOT NULL
          )::int AS flagged_delete,
          COUNT(*) FILTER (
            WHERE custom_fields IS NOT NULL AND custom_fields <> '{}'::jsonb
          )::int AS has_extra_fields
        FROM leads
        GROUP BY 1
      `;

  const grouped = new Map<
    string,
    {
      district: string;
      rawVariants: string[];
      total: number;
      unassigned: number;
      assigned: number;
      flaggedForDeletion: number;
      hasExtraFields: number;
    }
  >();

  for (const r of rows) {
    const key = normalizeDistrictKey(r.raw_district);
    const cur = grouped.get(key) ?? {
      district: key,
      rawVariants: [],
      total: 0,
      unassigned: 0,
      assigned: 0,
      flaggedForDeletion: 0,
      hasExtraFields: 0,
    };
    if (r.raw_district && !cur.rawVariants.includes(r.raw_district)) {
      cur.rawVariants.push(r.raw_district);
    }
    cur.total += Number(r.total || 0);
    cur.unassigned += Number(r.unassigned || 0);
    cur.assigned += Number(r.assigned || 0);
    cur.flaggedForDeletion += Number(r.flagged_delete || 0);
    cur.hasExtraFields += Number(r.has_extra_fields || 0);
    grouped.set(key, cur);
  }

  const districts = Array.from(grouped.values()).sort((a, b) => {
    if (b.unassigned !== a.unassigned) return b.unassigned - a.unassigned;
    return b.total - a.total;
  });

  return NextResponse.json({
    districts,
    totals: districts.reduce(
      (acc, d) => ({
        total: acc.total + d.total,
        unassigned: acc.unassigned + d.unassigned,
        assigned: acc.assigned + d.assigned,
        flaggedForDeletion: acc.flaggedForDeletion + d.flaggedForDeletion,
      }),
      { total: 0, unassigned: 0, assigned: 0, flaggedForDeletion: 0 },
    ),
  });
}
