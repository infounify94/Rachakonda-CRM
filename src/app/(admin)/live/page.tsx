"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Coffee,
  PauseCircle,
  PhoneCall,
  PhoneForwarded,
  PlayCircle,
  RefreshCw,
  UserCheck,
  WifiOff,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatMinutesCompact } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface LiveAgentRow {
  agentId: string;
  name: string;
  email: string;
  role: string;
  teams: { id: string; name: string }[];
  availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  derivedState: "ON_CALL" | "AVAILABLE" | "ON_BREAK" | "OFFLINE";
  timeInStateMinutes: number;
  breakMinutesToday: number;
  breakAllowanceMinutes: number;
  breakAdherencePct: number;
  breakAdherenceState: "OK" | "WARNING" | "BREACHED";
  assignedLeadsCount: number;
  maxActiveLeads: number;
  completedCallsToday: number;
  lastEntry: number | null;
  connectedCallsToday: number;
  talkMinutesToday: number;
  pendingCallbacksCount: number;
  overdueCallbacksCount: number;
  activeCall: {
    callId: string;
    leadId: string;
    leadCode: string;
    studentName: string;
    courseCode: string | null;
    campaignName: string | null;
    callStatus: string;
    dialedNumberType: string;
    provider: string;
    isSandbox: boolean;
    startedAt: string;
    elapsedSeconds: number;
  } | null;
}

interface LiveMonitorPayload {
  generatedAt: string;
  summary: {
    onlineAgents: number;
    availableAgents: number;
    onCallAgents: number;
    onBreakAgents: number;
    offlineAgents: number;
    activeCallsCount: number;
    completedCallsToday: number;
    pendingCallbacksTotal: number;
  };
  options: {
    teams: { id: string; name: string }[];
    agents: { id: string; name: string }[];
  };
  activeCalls: Array<{
    callId: string;
    leadId: string;
    leadCode: string;
    studentName: string;
    courseCode: string | null;
    campaignName: string | null;
    callStatus: string;
    dialedNumberType: string;
    provider: string;
    isSandbox: boolean;
    startedAt: string;
    elapsedSeconds: number;
    agentId: string;
    agentName: string;
  }>;
  agents: LiveAgentRow[];
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function LiveOperationsPage() {
  const [data, setData] = useState<LiveMonitorPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [teamId, setTeamId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [campaign, setCampaign] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tickOffset, setTickOffset] = useState(0);

  const loadLive = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (teamId) params.set("teamId", teamId);
        if (agentId) params.set("agentId", agentId);
        if (campaign.trim()) params.set("campaign", campaign.trim());

        const res = await apiFetch<LiveMonitorPayload>(`/api/v1/analytics/live?${params.toString()}`);
        setData(res);
        setTickOffset(0);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load live monitor");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [teamId, agentId, campaign],
  );

  useEffect(() => {
    loadLive(false);
  }, [loadLive]);

  useEffect(() => {
    if (!autoRefresh) return;
    const poll = window.setInterval(() => loadLive(true), 15_000);
    return () => window.clearInterval(poll);
  }, [autoRefresh, loadLive]);

  useEffect(() => {
    if (!data || data.activeCalls.length === 0) return;
    const ticker = window.setInterval(() => setTickOffset((t) => t + 1), 1000);
    return () => window.clearInterval(ticker);
  }, [data]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-600" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Team activity
            </h1>
            {autoRefresh && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                Live 15s
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Declared availability, saved mobile call results and pending work
            {data?.generatedAt
              ? ` · Last synced ${new Date(data.generatedAt).toLocaleTimeString("en-IN")}`
              : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {autoRefresh ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
            {autoRefresh ? "Pause Auto-Sync" : "Resume Auto-Sync"}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadLive(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="crm-card grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-3">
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

        <select
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        >
          <option value="">All Agents</option>
          {data?.options.agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={campaign}
          onChange={(e) => setCampaign(e.target.value)}
          placeholder="Filter by campaign (e.g. NEET-2027)..."
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        />
      </div>

      {error && <ErrorNotice message={error} onRetry={() => loadLive(false)} />}

      {loading || !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : (
        <>
          {/* Live Status Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatusTile
              icon={<UserCheck className="h-4 w-4 text-emerald-600" />}
              label="Online Agents"
              value={data.summary.onlineAgents}
              sub={`${data.summary.availableAgents} idle / available`}
              tone="emerald"
            />
            <StatusTile
              icon={<PhoneCall className="h-4 w-4 text-blue-600" />}
              label="Calls logged"
              value={data.summary.completedCallsToday}
              sub="Manual entries today"
              tone="blue"
            />
            <StatusTile
              icon={<Coffee className="h-4 w-4 text-amber-600" />}
              label="On Break"
              value={data.summary.onBreakAgents}
              sub="Monitored against quota"
              tone="amber"
            />
            <StatusTile
              icon={<WifiOff className="h-4 w-4 text-slate-500" />}
              label="Offline"
              value={data.summary.offlineAgents}
              sub="Signed out / off shift"
              tone="slate"
            />
            <StatusTile
              icon={<PhoneForwarded className="h-4 w-4 text-indigo-600" />}
              label="Connected today"
              value={data.agents.reduce((total,agent)=>total+agent.connectedCallsToday,0)}
              sub="Across visible callers"
              tone="indigo"
            />
            <StatusTile
              icon={<Activity className="h-4 w-4 text-rose-600" />}
              label="Pending Callbacks"
              value={data.summary.pendingCallbacksTotal}
              sub="Scheduled follow-ups"
              tone="rose"
            />
          </div>

          {/* Agent Supervisor Grid */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Team workload ({data.agents.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click any agent to inspect assigned leads or detailed call logs
                </p>
              </div>
            </div>

            {data.agents.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No matching telecallers found"
                  description="Clear your team or agent filter to view active callers."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      <th className="px-4 py-3">Agent & Team</th>
                      <th className="px-4 py-3">Availability</th>
                      <th className="px-4 py-3">Break Adherence</th>
                      <th className="px-4 py-3 text-right">Assigned Leads</th>
                      <th className="px-4 py-3 text-right">Completed / Connected</th>
                      <th className="px-4 py-3 text-right">Reported talk time</th>
                      <th className="px-4 py-3 text-right">Pending / Overdue</th>
                      <th className="px-4 py-3 text-right">Drill-down</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.agents.map((ag) => (
                      <tr
                        key={ag.agentId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-900/60"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {ag.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {ag.role}
                            {ag.teams.length > 0
                              ? ` · ${ag.teams.map((t) => t.name).join(", ")}`
                              : ""}
                          </p>
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          {ag.derivedState === "ON_CALL" ? (
                            <Badge tone="info">On Call ({ag.activeCall?.studentName})</Badge>
                          ) : ag.derivedState === "AVAILABLE" ? (
                            <Badge tone="success">
                              Available ({formatMinutesCompact(ag.timeInStateMinutes)})
                            </Badge>
                          ) : ag.derivedState === "ON_BREAK" ? (
                            <Badge tone="warning">
                              On Break ({formatMinutesCompact(ag.timeInStateMinutes)})
                            </Badge>
                          ) : (
                            <Badge tone="neutral">Offline</Badge>
                          )}
                        </td>

                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-slate-700 dark:text-slate-300">
                              {ag.breakMinutesToday}/{ag.breakAllowanceMinutes}m
                            </span>
                            <Badge
                              tone={
                                ag.breakAdherenceState === "BREACHED"
                                  ? "danger"
                                  : ag.breakAdherenceState === "WARNING"
                                    ? "warning"
                                    : "success"
                              }
                            >
                              {ag.breakAdherenceState}
                            </Badge>
                          </div>
                        </td>

                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {ag.assignedLeadsCount}
                          </span>
                          <span className="text-slate-400"> / {ag.maxActiveLeads}</span>
                        </td>

                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          <Link className="font-semibold text-blue-500 hover:underline" href={`/calls?agentId=${ag.agentId}`}>{ag.completedCallsToday} ({ag.connectedCallsToday} conn.)</Link>
                          <p className="text-xs text-[var(--text-muted)]">{ag.lastEntry ? "Saved " + new Date(ag.lastEntry).toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"}) : "No entry today"}</p>
                        </td>

                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {ag.talkMinutesToday} min
                        </td>

                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="text-slate-700 dark:text-slate-300">
                            {ag.pendingCallbacksCount}
                          </span>
                          {ag.overdueCallbacksCount > 0 && (
                            <span className="ml-1.5 font-semibold text-rose-600 dark:text-rose-400">
                              ({ag.overdueCallbacksCount} overdue)
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              href={`/leads?assignedAgentId=${ag.agentId}`}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                            >
                              Leads
                            </Link>
                            <Link
                              href={`/calls?agentId=${ag.agentId}`}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                            >
                              Calls
                            </Link>
                          </div>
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

function StatusTile({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  sub: string;
  tone: "emerald" | "blue" | "amber" | "slate" | "indigo" | "rose";
}) {
  const accent = {
    emerald: "border-l-emerald-500",
    blue: "border-l-blue-500",
    amber: "border-l-amber-500",
    slate: "border-l-slate-400",
    indigo: "border-l-indigo-500",
    rose: "border-l-rose-500",
  }[tone];

  return (
    <div className={`crm-card border-l-4 p-4 ${accent}`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>
    </div>
  );
}
