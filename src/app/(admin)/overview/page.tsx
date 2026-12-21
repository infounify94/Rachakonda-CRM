"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BellRing,
  CalendarClock,
  CheckCircle2,
  GraduationCap,
  PhoneCall,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel, pluralize } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface OverviewResponse {
  generatedAt: string;
  telephonyMode: string;
  kpis: {
    totalLeads: number;
    newLeadsToday: number;
    newLeads: number;
    assignedLeads: number;
    pendingFirstContact: number;
    totalCallAttempts: number;
    connectedCalls: number;
    uniqueStudentsReached: number;
    totalTalkMinutes: number;
    qualifiedInterested: number;
    counsellingBooked: number;
    admitted: number;
    dncSuppressed: number;
    followUpsOverdue: number;
    followUpsDueToday: number;
    pendingLeadRequests?: number;
  };
  callingTrend7d: { date: string; label: string; attempts: number; connected: number }[];
  funnel: {
    stage: string;
    label: string;
    count: number;
    pctOfTotal: number;
    pctOfAssigned: number | null;
  }[];
  callDispositions: { disposition: string; count: number }[];
  teamAvailability: { online: number; onBreak: number; offline: number };
  overdueAlerts: {
    id: string;
    dueAt: string;
    reason: string;
    leadId: string;
    studentName: string;
    leadCode: string;
    agentName: string;
  }[];
  campaignPerformance: { name: string; leads: number; interested: number; admitted: number }[];
  agentPerformance: {
    id: string;
    name: string;
    role: string;
    availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
    activeLeads: number;
    maxActiveLeads: number;
    totalCalls: number;
    connectedCalls: number;
    connectRatePct: number;
    talkMinutes: number;
  }[];
}

export default function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<OverviewResponse>("/api/v1/overview");
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxTrendVal = Math.max(1, ...(data?.callingTrend7d.map((d) => d.attempts) ?? [1]));
  const totalCallsForPct =
    data?.callDispositions.reduce((sum, item) => sum + item.count, 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Executive Dashboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Student acquisition funnel, calling activity trend, team availability, and conversion outcomes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <Link
            href="/live"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Live Monitor
          </Link>
          <Link
            href="/leads"
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-[var(--brand-primary)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
          >
            All Students
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {data && (data.kpis.pendingLeadRequests ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-4 w-4 text-amber-700 dark:text-amber-400" />
            <span>
              <strong>{data.kpis.pendingLeadRequests}</strong>{" "}
              {data.kpis.pendingLeadRequests === 1
                ? "agent lead-batch request awaiting review."
                : "agent lead-batch requests awaiting review."}
            </span>
          </div>
          <Link
            href="/assignments"
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Review Requests
          </Link>
        </div>
      )}

      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : data ? (
        <>
          {/* 8 Executive KPI Cards */}
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
            <KpiCard
              icon={Users}
              label="Total Leads"
              value={data.kpis.totalLeads}
              hint={`${data.kpis.newLeads} unassigned new`}
              accent="blue"
            />
            <KpiCard
              icon={UserPlus}
              label="New Leads Today"
              value={data.kpis.newLeadsToday}
              hint={`${data.kpis.pendingFirstContact} pending 1st contact`}
              accent="blue"
            />
            <KpiCard
              icon={PhoneCall}
              label="Calls Attempted"
              value={data.kpis.totalCallAttempts}
              hint={`${data.kpis.connectedCalls} connected (${data.kpis.totalTalkMinutes}m)`}
              accent="slate"
            />
            <KpiCard
              icon={CheckCircle2}
              label="Unique Students Reached"
              value={data.kpis.uniqueStudentsReached}
              hint="Distinct answered leads"
              accent="green"
            />
            <KpiCard
              icon={CheckCircle2}
              label="Interested Students"
              value={data.kpis.qualifiedInterested}
              hint="Qualified pipeline"
              accent="green"
            />
            <KpiCard
              icon={CalendarClock}
              label="Pending Callbacks"
              value={data.kpis.followUpsDueToday + data.kpis.followUpsOverdue}
              hint={`${data.kpis.followUpsOverdue} overdue`}
              accent={data.kpis.followUpsOverdue > 0 ? "red" : "amber"}
            />
            <KpiCard
              icon={GraduationCap}
              label="Counselling Booked"
              value={data.kpis.counsellingBooked}
              hint="Active counselling pipeline"
              accent="blue"
            />
            <KpiCard
              icon={Award}
              label="Admissions Completed"
              value={data.kpis.admitted}
              hint={`${data.kpis.dncSuppressed} DNC suppressed`}
              accent="green"
            />
          </div>

          {/* 7-Day Calling Activity Trend + Live Team Availability + Overdue Alerts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="crm-card p-5 lg:col-span-7">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Calling Activity Trend (Last 7 Days)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Daily call attempts vs. connected conversations.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-blue-500" /> Attempts
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Connected
                  </span>
                </div>
              </div>

              <div className="flex h-44 items-end gap-3 pt-4">
                {data.callingTrend7d.map((day) => {
                  const totalH = Math.round((day.attempts / maxTrendVal) * 100);
                  const connH = Math.round((day.connected / maxTrendVal) * 100);
                  return (
                    <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="tabular-nums text-[10px] font-semibold text-slate-500">
                        {day.attempts > 0 ? `${day.connected}/${day.attempts}` : "0"}
                      </div>
                      <div className="flex h-28 w-full items-end justify-center gap-1 rounded-lg bg-slate-50 px-1 py-1">
                        <div
                          className="w-3 rounded-t bg-blue-500 transition-all"
                          style={{ height: `${Math.max(totalH, day.attempts > 0 ? 8 : 0)}%` }}
                          title={`${day.label}: ${day.attempts} attempts`}
                        />
                        <div
                          className="w-3 rounded-t bg-emerald-500 transition-all"
                          style={{ height: `${Math.max(connH, day.connected > 0 ? 8 : 0)}%` }}
                          title={`${day.label}: ${day.connected} connected`}
                        />
                      </div>
                      <div className="text-[11px] text-slate-600">{day.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-6 lg:col-span-5">
              {/* Live Team Availability */}
              <div className="crm-card p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">Live Team Availability</h2>
                  <Link href="/live" className="text-xs font-semibold text-blue-700 hover:text-blue-800">
                    Open Live Monitor
                  </Link>
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-800/50 dark:bg-emerald-950/35">
                    <div className="text-xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                      {data.teamAvailability.online}
                    </div>
                    <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      Online
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800/50 dark:bg-amber-950/35">
                    <div className="text-xl font-bold tabular-nums text-amber-800 dark:text-amber-300">
                      {data.teamAvailability.onBreak}
                    </div>
                    <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      On Break
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                    <div className="text-xl font-bold tabular-nums text-slate-700 dark:text-slate-200">
                      {data.teamAvailability.offline}
                    </div>
                    <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Offline
                    </div>
                  </div>
                </div>
              </div>

              {/* Overdue Follow-up Alerts */}
              <div className="crm-card p-5">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                    <h2 className="text-sm font-semibold text-slate-900">Overdue Follow-up Alerts</h2>
                  </div>
                  <Link href="/follow-ups" className="text-xs font-semibold text-blue-700">
                    View all
                  </Link>
                </div>
                {data.overdueAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">Zero overdue callbacks right now.</p>
                ) : (
                  <div className="space-y-2">
                    {data.overdueAlerts.map((a) => (
                      <Link
                        key={a.id}
                        href={`/leads/${a.leadId}`}
                        className="flex items-center justify-between rounded-lg border border-red-100 bg-red-50/50 px-3 py-2 text-xs hover:bg-red-50"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-900">
                            {a.studentName}
                          </div>
                          <div className="truncate text-[11px] text-slate-600">
                            {a.agentName} · {a.reason}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-red-700">
                          {new Date(a.dueAt).toLocaleDateString()}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Funnel + Call Outcomes + Campaign Summary */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="crm-card p-5 lg:col-span-5">
              <h2 className="text-sm font-semibold text-slate-900">Lead Conversion Funnel</h2>
              <p className="mb-4 text-xs text-slate-500">
                % of total leads ({data.kpis.totalLeads}) and % of assigned ({data.kpis.assignedLeads}).
              </p>

              {data.kpis.totalLeads === 0 ? (
                <EmptyState
                  title="No leads yet"
                  description="Import a CSV/XLSX list or add a lead to start tracking funnel conversion."
                />
              ) : (
                <div className="space-y-3">
                  {data.funnel.map((step) => (
                    <div key={step.stage} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{step.label}</span>
                        <span className="tabular-nums text-slate-600">
                          <strong className="text-slate-900">{step.count}</strong> ({step.pctOfTotal}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${Math.max(step.pctOfTotal, step.count > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="crm-card p-5 lg:col-span-3">
              <h2 className="text-sm font-semibold text-slate-900">Call Outcomes</h2>
              <p className="mb-4 text-xs text-slate-500">
                {data.kpis.totalCallAttempts} attempts across {data.kpis.uniqueStudentsReached} unique reached.
              </p>
              {data.callDispositions.length === 0 ? (
                <p className="text-xs text-slate-500">No calls recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.callDispositions.map((item) => {
                    const pct =
                      totalCallsForPct > 0 ? Math.round((item.count / totalCallsForPct) * 100) : 0;
                    return (
                      <div key={item.disposition} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {formatEnumLabel(item.disposition)}
                          </span>
                          <span className="tabular-nums font-semibold text-slate-900">
                            {item.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${
                              item.disposition === "CONNECTED" ? "bg-emerald-600" : "bg-amber-500"
                            }`}
                            style={{ width: `${Math.max(pct, 4)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="crm-card p-5 lg:col-span-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Campaign Performance</h2>
                <Link href="/marketing" className="text-xs font-semibold text-blue-700">
                  Details
                </Link>
              </div>
              {data.campaignPerformance.length === 0 ? (
                <p className="text-xs text-slate-500">No attributed campaigns yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.campaignPerformance.map((c) => (
                    <div
                      key={c.name}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-semibold text-slate-800">{c.name}</span>
                      <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">
                        {pluralize(c.leads, "lead")} ·{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400">{c.admitted}</strong> adm
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Agent Performance Leaderboard */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">Agent Performance Leaderboard</h2>
              <Link href="/agents" className="text-xs font-semibold text-blue-700">
                Full Comparison →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                  <tr>
                    <th className="px-5 py-3">Agent</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Capacity</th>
                    <th className="px-4 py-3">Attempts</th>
                    <th className="px-4 py-3">Connected</th>
                    <th className="px-4 py-3">Connect %</th>
                    <th className="px-4 py-3">Talk Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.agentPerformance.map((ag) => (
                    <tr key={ag.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-slate-900">{ag.name}</td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            ag.availabilityStatus === "ONLINE"
                              ? "success"
                              : ag.availabilityStatus === "ON_BREAK"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {ag.availabilityStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-700">
                        {ag.activeLeads} / {ag.maxActiveLeads}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">{ag.totalCalls}</td>
                      <td className="px-4 py-3 tabular-nums font-semibold text-emerald-700">
                        {ag.connectedCalls}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">{ag.connectRatePct}%</td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">{ag.talkMinutes}m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number;
  hint: string;
  accent: "blue" | "green" | "amber" | "red" | "slate";
}) {
  const iconStyle = {
    blue: "bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300",
    green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
    red: "bg-red-50 text-red-700 dark:bg-red-950/70 dark:text-red-300",
    slate: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  }[accent];

  return (
    <div className="crm-card p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span className={`rounded-lg p-1.5 ${iconStyle}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{hint}</div>
    </div>
  );
}
