import { Prisma } from "@prisma/client";
import { getDistrictMatchTerms } from "@/lib/district-normalize";

export function allocationConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001"));
}

async function pickEligibleLeadIds(
  tx: Prisma.TransactionClient,
  opts: {
    limit: number;
    teamIds: string[] | null;
    preferredLanguages: string[] | null;
    district?: string | null;
    excludeIds: string[];
  },
): Promise<string[]> {
  if (opts.limit <= 0) return [];
  const teamClause =
    opts.teamIds === null
      ? Prisma.sql`assigned_team_id IS NULL`
      : Prisma.sql`assigned_team_id = ANY(${opts.teamIds}::uuid[])`;
  const langClause =
    opts.preferredLanguages && opts.preferredLanguages.length > 0
      ? Prisma.sql`AND preferred_language = ANY(${opts.preferredLanguages}::text[])`
      : Prisma.empty;
  let districtClause = Prisma.empty;
  if (opts.district && opts.district.trim()) {
    const trimmed = opts.district.trim();
    if (trimmed.toUpperCase() === "(UNSPECIFIED)") {
      districtClause = Prisma.sql`AND (district IS NULL OR district ~ '^[[:space:]_-]*$')`;
    } else {
      const terms = getDistrictMatchTerms(trimmed).map((t) => t.toUpperCase());
      if (!terms.length) return [];
      districtClause = Prisma.sql`AND UPPER(TRIM(regexp_replace(COALESCE(district, ''), '[[:space:]_-]+', ' ', 'g'))) = ANY(${terms}::text[])`;
    }
  }
  const excludeClause =
    opts.excludeIds.length > 0
      ? Prisma.sql`AND id <> ALL(${opts.excludeIds}::uuid[])`
      : Prisma.empty;

  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id
    FROM leads
    WHERE assigned_agent_id IS NULL
      AND ${teamClause}
      AND is_dnc = false
      AND allow_call = true
      AND stage = 'NEW'
      AND total_call_attempts = 0
      AND latest_connectivity IS NULL
      AND (custom_fields IS NULL OR NOT (custom_fields ? 'deletionFlag'))
      ${districtClause}
      ${langClause}
      ${excludeClause}
    ORDER BY lead_score DESC, created_at ASC, id ASC
    LIMIT ${opts.limit}
    FOR UPDATE SKIP LOCKED
  `;
  return rows.map((r) => r.id);
}

// Keep the team reserve ahead of the shared pool, then prefer matching languages in each.
export async function pickBatch(tx:Prisma.TransactionClient, count:number, teams:string[], languages:string[], district:string|null) {
  const picked:string[] = [];
  const pools = teams.length ? [teams,null] : [null];
  for (const teamIds of pools) {
    for (const preferredLanguages of languages.length ? [languages,null] : [null]) {
      if (picked.length >= count) return picked;
      const ids = await pickEligibleLeadIds(tx,{
        teamIds, preferredLanguages, limit:count-picked.length, district, excludeIds:picked,
      });
      picked.push(...ids);
    }
  }
  return picked;
}
