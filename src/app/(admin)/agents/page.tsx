"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Award,
  BarChart3,
  Clock,
  PhoneCall,
  RefreshCw,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface AgentPerfRow {
  agentId: string;
  name: string;
  email: string;
  role: string;
  availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  teams: { id: string; name: string }[];
  assignedLeadsCount: number;
  callsAttempted: number;
  connectedCalls: number;
  uniqueLeadsReached: number;
  connectionRatePct: number;
  interestedStudents: number;
  callbackTotal: number;
  callbackCompleted: number;
  callbackOnTime: number;
  callbackCompletionPct: number;
  avgConnectedSeconds: number;
  totalTalkMinutes: number;
  counsellingCount: number;
  counsellingConversionPct: number;
  admissionCount: number;
  admissionConversionPct: number;
}

interface TeamPerfRow {
  teamId: string;
  teamName: string;
  memberCount: number;
  callsAttempted: number;
  connectedCalls: number;
  uniqueLeadsReached: number;
  connectionRatePct: number;
  interestedStudents: number;
  totalTalkMinutes: number;
  counsellingCount: number;
  admissionCount: number;
  admissionConversionPct: number;
}

interface DailyTrendPoint {
  dateIso: string;
  label: string;
  attempts: number;
  connected: number;
  connectRatePct: number;
  talkMinutes: number;
}

interface AgentPerfPayload {
  filters: { days: number; teamId: string | null; includeSandbox: boolean };
  options: { teams: { id: string; name: string }[] };
  summary: {
    totalAgents: number;
    totalAttempts: number;
    totalConnected: number;
    totalUniqueReached: number;
    totalInterested: number;
    totalTalkMinutes: number;
    totalCounselling: number;
    totalAdmissions: number;
  };
  agents: AgentPerfRow[];
  teams: TeamPerfRow[];
  dailyTrend: DailyTrendPoint[];
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function AgentsPerformanceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = searchParams.get("tab") === "teams" ? "teams" : "agents";

  const [days, setDays] = useState("30");
  const [teamId, setTeamId] = useState("");
  const [includeSandbox, setIncludeSandbox] = useState(false);

  const [data, setData] = useState<AgentPerfPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPerf = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        days,
        includeSandbox: String(includeSandbox),
      });
      if (teamId) params.set("teamId", teamId);
      const res = await apiFetch<AgentPerfPayload>(`/api/v1/agents/performance?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load agent performance");
    } finally {
      setLoading(false);
    }
  }, [days, teamId, includeSandbox]);

  useEffect(() => {
    loadPerf();
  }, [loadPerf]);

  const setTab = (tab: "agents" | "teams") => {
    router.replace(tab === "teams" ? "/agents?tab=teams" : "/agents", { scroll: false });
  };

  const trendMax = Math.max(1, ...(data?.dailyTrend.map((d) => d.attempts) ?? [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Agent & Team Performance
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Calls attempted, unique student reach, talk time, callback discipline, and admission conversion
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setTab("agents")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                activeTab === "agents"
                  ? "bg-slate-900 text-white dark:bg-blue-600"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Agent Comparison
            </button>
            <button
              type="button"
              onClick={() => setTab("teams")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                activeTab === "teams"
                  ? "bg-slate-900 text-white dark:bg-blue-600"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Team Rollup
            </button>
          </div>

          <button
            type="button"
            onClick={loadPerf}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="crm-card flex flex-wrap items-center gap-3 p-3.5">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950">
          {[
            ["1", "Today"],
            ["7", "7d"],
            ["30", "30d"],
            ["90", "90d"],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setDays(val)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                days === val
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="">All Teams</option>
          {data?.options.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <input
            type="checkbox"
            checked={includeSandbox}
            onChange={(e) => setIncludeSandbox(e.target.checked)}
          />
          Include Sandbox Calls
        </label>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadPerf} />}

      {loading || !data ? (
        <div className="crm-card">
          <LoadingRows rows={7} />
        </div>
      ) : (
        <>
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <PerfKpi
              icon={PhoneCall}
              label="Call Attempts"
              value={data.summary.totalAttempts}
              sub={`${data.summary.totalConnected} connected`}
            />
            <PerfKpi
              icon={UserCheck}
              label="Unique Reached"
              value={data.summary.totalUniqueReached}
              sub={`${data.summary.totalAgents} active callers`}
            />
            <PerfKpi
              icon={TrendingUp}
              label="Interested"
              value={data.summary.totalInterested}
              sub="Qualified student interest"
            />
            <PerfKpi
              icon={Clock}
              label="Total Talk Time"
              value={`${data.summary.totalTalkMinutes}m`}
              sub="Connected conversation time"
            />
            <PerfKpi
              icon={BarChart3}
              label="Counselling"
              value={data.summary.totalCounselling}
              sub="Booked across callers"
            />
            <PerfKpi
              icon={Award}
              label="Admissions"
              value={data.summary.totalAdmissions}
              sub="Enrolled from assigned leads"
            />
          </div>

          {/* Daily Trend Strip */}
          <div className="crm-card p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team Calling Volume & Connect Trend
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daily total call attempts vs connected calls across filtered callers
                </p>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Last {Math.min(Number(days), 30)} day(s)
              </span>
            </div>

            <div className="flex h-36 items-end gap-1.5 overflow-x-auto pt-4">
              {data.dailyTrend.map((pt) => {
                const attemptHeight = Math.max(4, Math.round((pt.attempts / trendMax) * 100));
                const connHeight =
                  pt.attempts > 0
                    ? Math.round((pt.connected / pt.attempts) * attemptHeight)
                    : 0;
                return (
                  <div
                    key={pt.dateIso}
                    title={`${pt.label}: ${pt.connected}/${pt.attempts} connected (${pt.connectRatePct}%) · ${pt.talkMinutes}m talk`}
                    className="flex min-w-[26px] flex-1 flex-col items-center gap-1"
                  >
                    <div className="relative flex h-24 w-full items-end justify-center rounded-t bg-slate-100 dark:bg-slate-800/70">
                      <div
                        className="w-full rounded-t bg-blue-200 dark:bg-blue-900/70"
                        style={{ height: `${attemptHeight}%` }}
                      />
                      <div
                        className="absolute bottom-0 w-full rounded-t bg-emerald-600 dark:bg-emerald-500"
                        style={{ height: `${connHeight}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {pt.label.split(" ")[0]}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-200 dark:bg-blue-900" />
                Total Attempts
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" />
                Connected Calls
              </span>
            </div>
          </div>

          {activeTab === "agents" ? (
            <div className="crm-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Individual Agent Scorecard ({data.agents.length})
                </h2>
              </div>

              {data.agents.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No agent metrics available"
                    description="Adjust the team or date filters above."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                        <th className="px-4 py-3">Agent</th>
                        <th className="px-3 py-3 text-right">Attempts</th>
                        <th className="px-3 py-3 text-right">Connected</th>
                        <th className="px-3 py-3 text-right">Unique Reached</th>
                        <th className="px-3 py-3 text-right">Connect Rate</th>
                        <th className="px-3 py-3 text-right">Interested</th>
                        <th className="px-3 py-3 text-right">Callbacks Done</th>
                        <th className="px-3 py-3 text-right">Avg / Talk Time</th>
                        <th className="px-3 py-3 text-right">Counselling %</th>
                        <th className="px-3 py-3 text-right">Admission %</th>
                        <th className="px-4 py-3 text-right">Drill-Down</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.agents.map((ag) => (
                        <tr
                          key={ag.agentId}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-900/60"
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {ag.name}
                              </span>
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
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {ag.teams.map((t) => t.name).join(", ") || ag.role} · {ag.assignedLeadsCount} active leads
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums">
                            {ag.callsAttempted}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{ag.connectedCalls}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{ag.uniqueLeadsReached}</td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            <Badge tone={ag.connectionRatePct >= 45 ? "success" : "info"}>
                              {ag.connectionRatePct}%
                            </Badge>
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                            {ag.interestedStudents}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {ag.callbackCompleted}/{ag.callbackTotal} ({ag.callbackCompletionPct}%)
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            {formatDuration(ag.avgConnectedSeconds)} / {ag.totalTalkMinutes}m
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {ag.counsellingCount} ({ag.counsellingConversionPct}%)
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {ag.admissionCount} ({ag.admissionConversionPct}%)
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <Link
                              href={`/calls?agentId=${ag.agentId}`}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                            >
                              Call Logs
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="crm-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team Performance Comparison ({data.teams.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      <th className="px-5 py-3">Team</th>
                      <th className="px-4 py-3 text-right">Callers</th>
                      <th className="px-4 py-3 text-right">Attempts</th>
                      <th className="px-4 py-3 text-right">Connected</th>
                      <th className="px-4 py-3 text-right">Unique Reached</th>
                      <th className="px-4 py-3 text-right">Connect Rate</th>
                      <th className="px-4 py-3 text-right">Interested</th>
                      <th className="px-4 py-3 text-right">Talk Time</th>
                      <th className="px-4 py-3 text-right">Counselling</th>
                      <th className="px-5 py-3 text-right">Admissions (Yield)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.teams.map((tm) => (
                      <tr key={tm.teamId} className="hover:bg-slate-50/80 dark:hover:bg-slate-900/60">
                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {tm.teamName}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.memberCount}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {tm.callsAttempted}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.connectedCalls}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.uniqueLeadsReached}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.connectionRatePct}%</td>
                        <td className="px-4 py-3 text-right tabular-nums text-blue-700 dark:text-blue-400">
                          {tm.interestedStudents}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.totalTalkMinutes}m</td>
                        <td className="px-4 py-3 text-right tabular-nums">{tm.counsellingCount}</td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {tm.admissionCount} ({tm.admissionConversionPct}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PerfKpi({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  sub: string;
}) {
  return (
    <div className="crm-card p-4">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span className="font-medium">{label}</span>
        <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>
    </div>
  );
}

export default function AgentsPerformancePage() {
  return (
    <Suspense fallback={<LoadingRows rows={7} />}>
      <AgentsPerformanceContent />
    </Suspense>
  );
}
