import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? "30")));
  const rangeStart = new Date(Date.now() - days * 86_400_000);

  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const [sources, leads] = await Promise.all([
    prisma.leadSource.findMany({
      orderBy: { name: "asc" },
    }),
    prisma.lead.findMany({
      where: {
        AND: [scopeWhere, { createdAt: { gte: rangeStart } }],
      },
      select: {
        id: true,
        sourceId: true,
        campaignName: true,
        utmSource: true,
        utmMedium: true,
        utmCampaign: true,
        stage: true,
        isDnc: true,
      },
    }),
  ]);

  const sourceMap = new Map(sources.map((s) => [s.id, s]));

  const sourceStats = sources.map((src) => {
    const srcLeads = leads.filter((l) => l.sourceId === src.id);
    const qualified = srcLeads.filter((l) =>
      ["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage),
    ).length;
    const admitted = srcLeads.filter((l) => l.stage === "ADMITTED").length;
    return {
      id: src.id,
      code: src.code,
      name: src.name,
      channel: src.channel,
      isActive: src.isActive,
      leads: srcLeads.length,
      qualified,
      admitted,
      yieldPct: srcLeads.length > 0 ? Number(((admitted / srcLeads.length) * 100).toFixed(1)) : 0,
    };
  });

  const campaignGroups = new Map<
    string,
    {
      campaignName: string;
      sourceName: string;
      utmSource: string | null;
      utmMedium: string | null;
      leads: number;
      qualified: number;
      counsellingBooked: number;
      admitted: number;
      dnc: number;
    }
  >();

  for (const lead of leads) {
    const campaignKey = lead.campaignName?.trim() || lead.utmCampaign?.trim() || "Unattributed / Direct";
    const sourceName = lead.sourceId ? (sourceMap.get(lead.sourceId)?.name ?? "Unknown") : "Direct";
    const mapKey = `${campaignKey}__${sourceName}__${lead.utmSource ?? ""}__${lead.utmMedium ?? ""}`;

    const entry = campaignGroups.get(mapKey) ?? {
      campaignName: campaignKey,
      sourceName,
      utmSource: lead.utmSource,
      utmMedium: lead.utmMedium,
      leads: 0,
      qualified: 0,
      counsellingBooked: 0,
      admitted: 0,
      dnc: 0,
    };

    entry.leads += 1;
    if (["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(lead.stage)) {
      entry.qualified += 1;
    }
    if (["COUNSELLING_BOOKED", "ADMITTED"].includes(lead.stage)) {
      entry.counsellingBooked += 1;
    }
    if (lead.stage === "ADMITTED") {
      entry.admitted += 1;
    }
    if (lead.isDnc) {
      entry.dnc += 1;
    }
    campaignGroups.set(mapKey, entry);
  }

  const campaigns = Array.from(campaignGroups.values())
    .map((c) => ({
      ...c,
      qualifiedPct: c.leads > 0 ? Number(((c.qualified / c.leads) * 100).toFixed(1)) : 0,
      yieldPct: c.leads > 0 ? Number(((c.admitted / c.leads) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.leads - a.leads);

  return NextResponse.json({
    days,
    summary: {
      totalLeads: leads.length,
      totalSources: sources.length,
      activeCampaigns: campaigns.filter((c) => c.campaignName !== "Unattributed / Direct").length,
      qualifiedLeads: leads.filter((l) =>
        ["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage),
      ).length,
      admittedLeads: leads.filter((l) => l.stage === "ADMITTED").length,
    },
    sources: sourceStats,
    campaigns,
  });
}
