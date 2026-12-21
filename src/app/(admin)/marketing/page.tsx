"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Award, Globe, Megaphone, RefreshCw, ShieldAlert, TrendingUp } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface MarketingPayload {
  days: number;
  summary: {
    totalLeads: number;
    totalSources: number;
    activeCampaigns: number;
    qualifiedLeads: number;
    admittedLeads: number;
  };
  sources: {
    id: string;
    code: string;
    name: string;
    channel: string;
    isActive: boolean;
    leads: number;
    qualified: number;
    admitted: number;
    yieldPct: number;
  }[];
  campaigns: {
    campaignName: string;
    sourceName: string;
    utmSource: string | null;
    utmMedium: string | null;
    leads: number;
    qualified: number;
    counsellingBooked: number;
    admitted: number;
    dnc: number;
    qualifiedPct: number;
    yieldPct: number;
  }[];
}

export default function MarketingAttributionPage() {
  const [days, setDays] = useState("30");
  const [data, setData] = useState<MarketingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMarketing = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MarketingPayload>(`/api/v1/marketing?days=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load marketing attribution");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadMarketing();
  }, [loadMarketing]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Campaigns, Lead Sources & Attribution
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Real PostgreSQL attribution across public enquiry UTMs, CSV imports, and source channels
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {[
              ["7", "7d"],
              ["30", "30d"],
              ["90", "90d"],
              ["365", "1y"],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDays(val)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  days === val
                    ? "bg-slate-900 text-white dark:bg-blue-600"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadMarketing}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Phase 6 Ad Platform Status Notice */}
      <div className="crm-card border-amber-200 bg-amber-50/70 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-700 dark:text-amber-400" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Meta Lead Ads & Google Ads Cost/Spend Sync — Phase 6 Deferred
              </p>
              <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                Lead counts, UTMs, qualification rates, and admissions below come live from your CRM database. Ad-spend ROI / Cost-per-Admission metrics will activate when Meta & Google Ads webhook credentials are connected. Meanwhile, generate UTM links in{" "}
                <Link href="/communications" className="font-semibold text-blue-600 hover:underline">
                  Communication & UTM Hub
                </Link>
                .
              </p>
            </div>
          </div>
          <Badge tone="warning">Ad Spend Sync Unconfigured</Badge>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadMarketing} />}

      {loading || !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricBox icon={Megaphone} label="Attributed Leads" value={data.summary.totalLeads} />
            <MetricBox icon={Globe} label="Active Campaigns" value={data.summary.activeCampaigns} />
            <MetricBox icon={TrendingUp} label="Qualified Leads" value={data.summary.qualifiedLeads} />
            <MetricBox icon={Award} label="Admissions Won" value={data.summary.admittedLeads} />
          </div>

          {/* Lead Sources Directory */}
          <div className="crm-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Lead Sources ({data.sources.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    <th className="px-5 py-3">Source Name</th>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Channel</th>
                    <th className="px-4 py-3 text-right">Leads</th>
                    <th className="px-4 py-3 text-right">Qualified</th>
                    <th className="px-4 py-3 text-right">Admitted</th>
                    <th className="px-4 py-3 text-right">Yield %</th>
                    <th className="px-5 py-3 text-right">Drill-Down</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.sources.map((src) => (
                    <tr key={src.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/60">
                      <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {src.name}
                      </td>
                      <td className="px-4 py-3 mono-code text-slate-600 dark:text-slate-400">
                        {src.code}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="neutral">{src.channel}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{src.leads}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-blue-700 dark:text-blue-400">
                        {src.qualified}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {src.admitted}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{src.yieldPct}%</td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={`/leads?sourceId=${src.id}`}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                        >
                          View Leads
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Campaign & UTM Attribution Table */}
          <div className="crm-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Campaign & UTM Attribution ({data.campaigns.length})
              </h2>
            </div>

            {data.campaigns.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No attributed leads in selected period"
                  description="Capture leads through /enquiry with UTM tags or import spreadsheets with Campaign Names."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      <th className="px-5 py-3">Campaign</th>
                      <th className="px-4 py-3">Source / UTM</th>
                      <th className="px-4 py-3 text-right">Leads</th>
                      <th className="px-4 py-3 text-right">Qualified (%)</th>
                      <th className="px-4 py-3 text-right">Counselling</th>
                      <th className="px-4 py-3 text-right">Admitted (Yield)</th>
                      <th className="px-5 py-3 text-right">Filter Leads</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.campaigns.map((c, idx) => (
                      <tr
                        key={`${c.campaignName}-${idx}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-900/60"
                      >
                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {c.campaignName}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          {c.sourceName}
                          {c.utmSource || c.utmMedium
                            ? ` (${c.utmSource ?? "—"} / ${c.utmMedium ?? "—"})`
                            : ""}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">{c.leads}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {c.qualified} ({c.qualifiedPct}%)
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{c.counsellingBooked}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {c.admitted} ({c.yieldPct}%)
                        </td>
                        <td className="px-5 py-3 text-right">
                          {c.campaignName !== "Unattributed / Direct" ? (
                            <Link
                              href={`/leads?campaign=${encodeURIComponent(c.campaignName)}`}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                            >
                              Open Leads
                            </Link>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MetricBox({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
}) {
  return (
    <div className="crm-card p-4">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span className="font-medium">{label}</span>
        <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value.toLocaleString("en-IN")}
      </div>
    </div>
  );
}
