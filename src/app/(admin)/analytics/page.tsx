"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Award,
  BarChart3,
  Bot,
  Clock,
  Filter,
  Flame,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Timer,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel, formatMinutesCompact } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";
import { HEATMAP_HOURS } from "@/server/modules/analytics/compute-metrics";

interface BreakdownRow {
  label: string;
  leads: number;
  reached: number;
  interested: number;
  admitted: number;
  yieldPct: number;
}

interface AdvancedAnalyticsResponse {
  filters: { days: number; includeSandbox: boolean };
  options: {
    courses: { id: string; code: string; name: string }[];
    sources: { id: string; name: string }[];
    agents: { id: string; name: string }[];
  };
  summary: {
    totalLeads: number;
    totalCalls: number;
    connectedCalls: number;
    connectRatePct: number;
    avgConnectedSeconds: number;
    counsellingBooked: number;
    counsellingAttended: number;
    counsellingAttendancePct: number;
    admissionsTotal: number;
    influencedAdmissions: number;
    directAdmissions: number;
  };
  funnel: {
    key: string;
    label: string;
    count: number;
    pctOfTotal: number;
    pctOfPrev: number;
  }[];
  durationBuckets: {
    key: string;
    label: string;
    count: number;
    pct: number;
  }[];
  heatmap7x24: {
    dayIndex: number;
    dayLabel: string;
    cells: Record<number, { attempts: number; connected: number; connectRatePct: number }>;
  }[];
  dayWiseCallingTrend: {
    dateIso: string;
    label: string;
    attempts: number;
    connected: number;
    connectRatePct: number;
    talkMinutes: number;
  }[];
  hourlyConnectRate: {
    hour: number;
    label: string;
    attempts: number;
    connected: number;
    connectRatePct: number;
  }[];
  repeatCallAnalysis: {
    bucket: string;
    attempts: number;
    connected: number;
    interested: number;
    connectRatePct: number;
    interestRatePct: number;
  }[];
  followUpAgeing: {
    key: string;
    label: string;
    count: number;
    pct: number;
  }[];
  connectivityBreakdown: { key: string; count: number }[];
  interestBreakdown: { key: string; count: number }[];
  whoSpokeBreakdown: { key: string; count: number }[];
  callbackMetrics: {
    totalFollowUps: number;
    completedCount: number;
    onTimeCount: number;
    onTimeRatePct: number;
    overdueCount: number;
    avgReschedules: number;
  };
  firstContactSla: {
    evaluated: number;
    withinSla: number;
    slaPct: number;
    slaMinutes: number;
  };
  coursePerformance: BreakdownRow[];
  campaignPerformance: BreakdownRow[];
  locationPerformance: BreakdownRow[];
  liveAgentBoard: {
    agentId: string;
    name: string;
    role: string;
    availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
    timeInStateMinutes: number;
    breakMinutesToday: number;
    breakAllowanceMinutes: number;
    breakAdherencePct: number;
    breakAdherenceState: "OK" | "WARNING" | "BREACHED";
    callsToday: number;
    connectedToday: number;
    talkMinutesToday: number;
    firstCallAt: string | null;
    lastCallAt: string | null;
    overdueFollowUps: number;
  }[];
}

function AdvancedAnalyticsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sectionTab = searchParams.get("tab") ?? "overview";

  const [days, setDays] = useState("30");
  const [courseId, setCourseId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [includeSandbox, setIncludeSandbox] = useState(false);
  const [drillTab, setDrillTab] = useState<"course" | "campaign" | "location">("course");

  const [data, setData] = useState<AdvancedAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        days,
        includeSandbox: String(includeSandbox),
      });
      if (courseId) params.set("courseId", courseId);
      if (sourceId) params.set("sourceId", sourceId);
      if (agentId) params.set("agentId", agentId);

      const res = await apiFetch<AdvancedAnalyticsResponse>(
        `/api/v1/analytics/advanced?${params.toString()}`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load advanced analytics");
    } finally {
      setLoading(false);
    }
  }, [days, courseId, sourceId, agentId, includeSandbox]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  };

  const formatTime = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";

  const drillRows =
    drillTab === "course"
      ? data?.coursePerformance ?? []
      : drillTab === "campaign"
        ? data?.campaignPerformance ?? []
        : data?.locationPerformance ?? [];

  const maxDailyAttempts = Math.max(
    1,
    ...(data?.dayWiseCallingTrend?.map((d) => d.attempts) ?? [1]),
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Advanced CRM Tracking & Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Day-wise & hour-wise calling performance, repeat-call analysis, follow-up ageing, 8-stage funnel, and 7×24 heatmaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {[
              ["overview", "Calling & Heatmap"],
              ["quality", "Call Quality"],
              ["funnel", "Conversion Funnel"],
              ["ai", "AI Insights"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() =>
                  router.replace(key === "overview" ? "/analytics" : `/analytics?tab=${key}`, {
                    scroll: false,
                  })
                }
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  sectionTab === key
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
            onClick={loadAnalytics}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {sectionTab === "quality" && data && (
        <div className="crm-card border-blue-200 bg-blue-50/50 p-5 dark:border-blue-800/60 dark:bg-blue-950/30">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-xs">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Call Quality & Duration Hygiene
                </h2>
                <Badge tone="info">Recording Pending Phase 4</Badge>
              </div>
              <p className="text-slate-700 dark:text-slate-300">
                Current call quality uses real duration tiers, connect ratio ({data.summary.connectRatePct}%), 15-min SLA adherence ({data.firstContactSla.slaPct}%), and on-time callbacks ({data.callbackMetrics.onTimeRatePct}%). Automated call-recording playback and QA rubrics activate after connecting Cloud Telephony (Phase 4).
              </p>
            </div>
            <Link
              href="/calls"
              className="inline-flex h-8 items-center rounded-lg border border-blue-300 bg-white px-3 text-xs font-semibold text-blue-800 hover:bg-blue-50 dark:border-blue-700 dark:bg-slate-900 dark:text-blue-200"
            >
              Review Call Logs
            </Link>
          </div>
        </div>
      )}

      {sectionTab === "ai" && (
        <div className="crm-card border-amber-200 bg-amber-50/60 p-5 dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex items-start gap-3">
            <Bot className="mt-0.5 h-5 w-5 text-amber-700 dark:text-amber-400" />
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  AI Call Intelligence & Objection Clustering — Phase 7 Deferred
                </h2>
                <Badge tone="warning">Unconfigured</Badge>
              </div>
              <p className="text-slate-700 dark:text-slate-300">
                Real-time call transcription, Telugu/Hindi/English AI summaries, objection taxonomy clustering, and automated QA scoring require a connected Cloud Telephony recording pipeline (Phase 4) and transcription worker (Phase 7). No synthetic AI scores are fabricated here.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Facet Filter Bar */}
      <div className="crm-card flex flex-wrap items-center gap-3 p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <Filter className="h-3.5 w-3.5" />
          Filters:
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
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
                days === val ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="">All Courses</option>
          {data?.options.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code}
            </option>
          ))}
        </select>

        <select
          value={sourceId}
          onChange={(e) => setSourceId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="">All Sources</option>
          {data?.options.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="">All Agents</option>
          {data?.options.agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-medium text-amber-900">
          <input
            type="checkbox"
            checked={includeSandbox}
            onChange={(e) => setIncludeSandbox(e.target.checked)}
          />
          Include Sandbox Test Calls
        </label>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadAnalytics} />}

      {loading && !data ? (
        <div className="crm-card">
          <LoadingRows rows={8} />
        </div>
      ) : data ? (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            <StatCard
              icon={Activity}
              label="Connect Rate"
              value={`${data.summary.connectRatePct}%`}
              sub={`${data.summary.connectedCalls} / ${data.summary.totalCalls} calls`}
            />
            <StatCard
              icon={Timer}
              label="Avg Talk Duration"
              value={formatDuration(data.summary.avgConnectedSeconds)}
              sub="Connected calls only"
            />
            <StatCard
              icon={Clock}
              label="1st-Contact SLA"
              value={`${data.firstContactSla.slaPct}%`}
              sub={`${data.firstContactSla.withinSla}/${data.firstContactSla.evaluated} ≤ ${data.firstContactSla.slaMinutes}m`}
            />
            <StatCard
              icon={BarChart3}
              label="On-Time Callbacks"
              value={`${data.callbackMetrics.onTimeRatePct}%`}
              sub={`${data.callbackMetrics.overdueCount} overdue · ${data.callbackMetrics.avgReschedules} avg resched.`}
            />
            <StatCard
              icon={Flame}
              label="Counselling Att."
              value={`${data.summary.counsellingAttendancePct}%`}
              sub={`${data.summary.counsellingAttended}/${data.summary.counsellingBooked} attended`}
            />
            <StatCard
              icon={Award}
              label="Admissions"
              value={data.summary.admissionsTotal}
              sub={`${data.summary.influencedAdmissions} telecalled · ${data.summary.directAdmissions} direct`}
            />
          </div>

          {/* Supervisor Live Operations & Break Adherence Board */}
          <div className="crm-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Supervisor Monitoring & Break Adherence (Today)
                </h2>
                <p className="text-xs text-slate-500">
                  Tracks explicit agent presence, time in current state, break allowance (amber at 80%, red at 100%), and overdue callbacks.
                </p>
              </div>
              <Badge tone="neutral">{data.liveAgentBoard.length} active staff</Badge>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Agent</th>
                    <th className="px-4 py-3">Presence & Time-in-State</th>
                    <th className="px-4 py-3">Break Adherence</th>
                    <th className="px-4 py-3">Calls / Connected</th>
                    <th className="px-4 py-3">Talk Time</th>
                    <th className="px-4 py-3">1st – Last Call</th>
                    <th className="px-4 py-3">Overdue Callbacks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.liveAgentBoard.map((ag) => (
                    <tr key={ag.agentId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-slate-900">{ag.name}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {ag.availabilityStatus === "ONLINE" && <Badge tone="success">● Online</Badge>}
                          {ag.availabilityStatus === "ON_BREAK" && <Badge tone="warning">● On Break</Badge>}
                          {ag.availabilityStatus === "OFFLINE" && <Badge tone="neutral">● Offline</Badge>}
                          <span className="tabular-nums text-slate-500 dark:text-slate-400">
                            {formatMinutesCompact(ag.timeInStateMinutes)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                ag.breakAdherenceState === "BREACHED"
                                  ? "bg-red-600"
                                  : ag.breakAdherenceState === "WARNING"
                                    ? "bg-amber-500"
                                    : "bg-emerald-600"
                              }`}
                              style={{ width: `${Math.min(100, ag.breakAdherencePct)}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-slate-700">
                            {ag.breakMinutesToday}/{ag.breakAllowanceMinutes}m
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">
                        {ag.callsToday} / <strong>{ag.connectedToday}</strong>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-800">{ag.talkMinutesToday}m</td>
                      <td className="px-4 py-3 tabular-nums text-slate-600">
                        {formatTime(ag.firstCallAt)} – {formatTime(ag.lastCallAt)}
                      </td>
                      <td className="px-4 py-3">
                        {ag.overdueFollowUps > 0 ? (
                          <Badge tone="danger">{ag.overdueFollowUps} overdue</Badge>
                        ) : (
                          <Badge tone="success">0 overdue</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 8-Stage Funnel + Duration Buckets & Who Spoke */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="crm-card p-5 lg:col-span-7">
              <h2 className="text-sm font-semibold text-slate-900">
                8-Stage Student Acquisition Funnel
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Dual denominators shown for every stage: % of Total Leads and % conversion from the previous stage.
              </p>

              <div className="space-y-3">
                {data.funnel.map((step, i) => (
                  <div key={step.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{step.label}</span>
                      <span className="tabular-nums text-slate-600">
                        <strong className="text-slate-900">{step.count}</strong> ({step.pctOfTotal}% of total
                        {i > 0 ? ` · ${step.pctOfPrev}% of prev` : ""})
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${
                          step.key === "admitted"
                            ? "bg-emerald-600"
                            : step.key.startsWith("counselling")
                              ? "bg-indigo-600"
                              : "bg-blue-600"
                        }`}
                        style={{ width: `${Math.max(step.pctOfTotal, step.count > 0 ? 3 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-6 lg:col-span-5">
              {/* Call Duration Buckets */}
              <div className="crm-card p-5">
                <h2 className="text-sm font-semibold text-slate-900">Call Duration Distribution</h2>
                <p className="mb-3 text-xs text-slate-500">
                  Connected call length tiers distinguish quick hangups from deep parent counselling.
                </p>
                <div className="space-y-2.5">
                  {data.durationBuckets.map((b) => (
                    <div key={b.key} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-700">{b.label}</span>
                        <span className="tabular-nums font-semibold text-slate-900">
                          {b.count} ({b.pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${Math.max(b.pct, b.count > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Who Spoke & Interest */}
              <div className="crm-card p-5">
                <h2 className="mb-3 text-sm font-semibold text-slate-900">
                  Conversation Participants (Who Spoke)
                </h2>
                {data.whoSpokeBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">No connected calls in this window.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {data.whoSpokeBreakdown.map((w) => (
                      <div
                        key={w.key}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {formatEnumLabel(w.key)}:
                        </span>{" "}
                        <strong className="tabular-nums text-slate-900">{w.count}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Day-wise Calling Trend + Hour-wise Connection Rate */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="crm-card p-5 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Day-Wise Calling Performance
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Daily dial volume vs connected conversations (IST)
                  </p>
                </div>
                <Link
                  href="/calls"
                  className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  Inspect Call Logs →
                </Link>
              </div>
              <div className="flex h-36 items-end gap-1.5 overflow-x-auto pt-3">
                {data.dayWiseCallingTrend.map((d) => {
                  const hTotal = Math.max(4, Math.round((d.attempts / maxDailyAttempts) * 100));
                  const hConn = d.attempts > 0 ? Math.round((d.connected / d.attempts) * hTotal) : 0;
                  return (
                    <div
                      key={d.dateIso}
                      title={`${d.label}: ${d.connected}/${d.attempts} connected (${d.connectRatePct}%)`}
                      className="flex min-w-[24px] flex-1 flex-col items-center gap-1"
                    >
                      <div className="relative flex h-24 w-full items-end rounded-t bg-slate-100 dark:bg-slate-800">
                        <div
                          className="w-full rounded-t bg-blue-200 dark:bg-blue-900/70"
                          style={{ height: `${hTotal}%` }}
                        />
                        <div
                          className="absolute bottom-0 w-full rounded-t bg-emerald-600"
                          style={{ height: `${hConn}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {d.label.split(" ")[0]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="crm-card p-5 lg:col-span-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hour-Wise Connection Rate (8 AM – 8 PM IST)
              </h2>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                Contactability percentage across daily calling hours
              </p>
              <div className="flex h-36 items-end gap-1.5 pt-3">
                {data.hourlyConnectRate.map((hr) => (
                  <div
                    key={hr.hour}
                    title={`${hr.label}: ${hr.connected}/${hr.attempts} connected (${hr.connectRatePct}%)`}
                    className="flex flex-1 flex-col items-center gap-1"
                  >
                    <span className="text-[9px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                      {hr.attempts > 0 ? `${Math.round(hr.connectRatePct)}%` : ""}
                    </span>
                    <div className="flex h-20 w-full items-end rounded-t bg-slate-100 dark:bg-slate-800">
                      <div
                        className="w-full rounded-t bg-indigo-600 dark:bg-indigo-500"
                        style={{ height: `${Math.max(hr.connectRatePct, hr.attempts > 0 ? 6 : 0)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">{hr.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Repeat-Call Analysis + Follow-up Ageing */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="crm-card p-5 lg:col-span-6">
              <div className="mb-3 flex items-center gap-2">
                <Repeat className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Repeat-Call Conversion Analysis
                </h2>
              </div>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                Connect and interest yield across 1st, 2nd, and 3rd+ call attempts per student.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Attempt Tier</th>
                      <th className="px-3 py-2 text-right">Attempts</th>
                      <th className="px-3 py-2 text-right">Connected</th>
                      <th className="px-3 py-2 text-right">Connect %</th>
                      <th className="px-3 py-2 text-right">Interested</th>
                      <th className="px-3 py-2 text-right">Interest %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.repeatCallAnalysis.map((r) => (
                      <tr key={r.bucket}>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {r.bucket}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{r.attempts}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{r.connected}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-medium">
                          {r.connectRatePct}%
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                          {r.interested}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{r.interestRatePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="crm-card p-5 lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-600" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Pending Follow-Up Ageing
                  </h2>
                </div>
                <Link
                  href="/follow-ups"
                  className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  Open Follow-up Queue →
                </Link>
              </div>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                Ageing buckets of currently pending student callbacks in the filtered period.
              </p>
              <div className="space-y-3">
                {data.followUpAgeing.map((b) => (
                  <div key={b.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{b.label}</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {b.count} ({b.pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          b.key === "on_time"
                            ? "bg-emerald-600"
                            : b.key === "overdue_1_2d"
                              ? "bg-amber-500"
                              : "bg-rose-600"
                        }`}
                        style={{ width: `${Math.max(b.pct, b.count > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 7x24 Calling Time Connect-Rate Heatmap */}
          <div className="crm-card overflow-hidden p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  7×24 Calling Time Heatmap (IST — Mon to Sun, 8 AM to 8 PM)
                </h2>
                <p className="text-xs text-slate-500">
                  Identifies peak hours when students & parents answer calls. Cells show Connect % (Connected / Attempts).
                </p>
              </div>
              {!includeSandbox && (
                <Badge tone="success">
                  <ShieldAlert className="h-3 w-3" />
                  Production Calls Only
                </Badge>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-center text-[11px]">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-2 pr-3 text-left font-semibold">Day</th>
                    {HEATMAP_HOURS.map((h) => (
                      <th key={h} className="px-1 py-2 font-medium tabular-nums">
                        {h > 12 ? `${h - 12}p` : h === 12 ? "12p" : `${h}a`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.heatmap7x24.map((row) => (
                    <tr key={row.dayLabel}>
                      <td className="py-1.5 pr-3 text-left font-semibold text-slate-700">
                        {row.dayLabel}
                      </td>
                      {HEATMAP_HOURS.map((h) => {
                        const cell = row.cells[h];
                        const color =
                          cell.attempts === 0
                            ? "bg-slate-50 text-slate-300"
                            : cell.connectRatePct >= 60
                              ? "bg-emerald-600 text-white font-semibold"
                              : cell.connectRatePct >= 30
                                ? "bg-emerald-200 text-emerald-950 font-semibold"
                                : "bg-amber-100 text-amber-900 font-medium";
                        return (
                          <td key={h} className="p-0.5">
                            <div
                              title={`${row.dayLabel} ${h}:00 — ${cell.connected}/${cell.attempts} connected (${cell.connectRatePct}%)`}
                              className={`rounded py-1.5 tabular-nums ${color}`}
                            >
                              {cell.attempts === 0 ? "·" : `${Math.round(cell.connectRatePct)}%`}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Course / Campaign / Location Drill-Down Table */}
          <div className="crm-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Conversion Yield Drill-Down
              </h2>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(
                  [
                    ["course", "By Course"],
                    ["campaign", "By Campaign / Source"],
                    ["location", "By City / Location"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDrillTab(key)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold ${
                      drillTab === key ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                  <tr>
                    <th className="px-5 py-3">Segment</th>
                    <th className="px-4 py-3">Total Leads</th>
                    <th className="px-4 py-3">Unique Reached</th>
                    <th className="px-4 py-3">Interested / Qualified</th>
                    <th className="px-4 py-3">Admitted</th>
                    <th className="px-4 py-3">Admission Yield %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drillRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-6 text-center text-slate-500">
                        No data for selected filters.
                      </td>
                    </tr>
                  ) : (
                    drillRows.map((row) => (
                      <tr key={row.label} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {drillTab === "course" ? (
                            <Link href={`/leads?q=${encodeURIComponent(row.label)}`} className="hover:text-blue-600 hover:underline">
                              {row.label}
                            </Link>
                          ) : drillTab === "campaign" ? (
                            <Link href={`/leads?campaign=${encodeURIComponent(row.label)}`} className="hover:text-blue-600 hover:underline">
                              {row.label}
                            </Link>
                          ) : (
                            <Link href={`/leads?q=${encodeURIComponent(row.label)}`} className="hover:text-blue-600 hover:underline">
                              {row.label}
                            </Link>
                          )}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-slate-800">{row.leads}</td>
                        <td className="px-4 py-3 tabular-nums text-slate-800">{row.reached}</td>
                        <td className="px-4 py-3 tabular-nums text-blue-700 font-medium">
                          {row.interested}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-emerald-700 font-semibold">
                          {row.admitted}
                        </td>
                        <td className="px-4 py-3 tabular-nums font-semibold text-slate-900">
                          {row.yieldPct}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatCard({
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
        <Icon className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{sub}</div>
    </div>
  );
}

export default function AdvancedAnalyticsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={8} />}>
      <AdvancedAnalyticsContent />
    </Suspense>
  );
}
