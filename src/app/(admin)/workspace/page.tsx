"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  GraduationCap,
  MapPin,
  PhoneCall,
  PhoneMissed,
  PlusCircle,
  Radio,
  ReceiptIndianRupee,
  RefreshCw,
  Users,
  WifiOff,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel, pluralize } from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface WorkspaceLead {
  id: string;
  leadCode: string;
  studentName: string;
  guardianName: string | null;
  primaryPhoneDisplay: string;
  guardianPhoneDisplay: string;
  courseCode: string | null;
  courseName: string | null;
  city: string | null;
  preferredLanguage: string;
  campaignName: string | null;
  stage: string;
  leadScore: number;
  totalCallAttempts: number;
}

interface RecentCallItem {
  id: string;
  leadId: string;
  leadCode: string;
  studentName: string;
  primaryPhoneDisplay: string;
  courseCode: string | null;
  district: string | null;
  stage: string;
  connectivity: string | null;
  interest: string | null;
  whoSpoke: string | null;
  durationSeconds: number;
  notes: string | null;
  startedAt: string;
  nextFollowUpAt: string | null;
}

interface WorkspaceResponse {
  agent: {
    id: string;
    name: string;
    role: string;
    dailyCallTarget: number;
    availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  };
  mobile: {
    ready: number;
    overdue: number;
    visits: number;
    receipts: number;
    enrolled: number;
    revenue: number;
    incentive: number;
  };
  pipelineCounts?: {
    remaining: number;
    contacted: number;
    interested: number;
    parentDiscussion: number;
    ready: number;
    notConnected: number;
    declined: number;
    admitted: number;
  };
  progress?: {
    daily: ProgressBucket;
    weekly: ProgressBucket;
    monthly: ProgressBucket;
  };
  recentCallsToday?: RecentCallItem[];
  today: {
    admissionsToday: number;
    assignedActive: number;
    contactedTotal: number;
    pendingUntouched: number;
    callsCompletedToday: number;
    connectedToday: number;
    interestedToday: number;
    talkMinutesToday: number;
    pendingFollowUps: number;
  };
  leadQuota: {
    atCapacity: boolean;
    eligibleForMoreLeads: boolean;
    hasPendingRequest: boolean;
    eligibilityReason: string;
  };
  nextLead: WorkspaceLead | null;
  queue: WorkspaceLead[];
  recentRequests: {
    id: string;
    requestedCount: number;
    assignedCount: number;
    status: "PENDING" | "APPROVED" | "REJECTED";
    createdAt: string;
  }[];
}

type ProgressBucket = {
  calls: number;
  connected: number;
  interested: number;
  talkMinutes: number;
  ringMinutes: number;
  autoLogPct: number;
  visits: number;
  enrolled: number;
  revenueInr: number;
};

type DeskTab = "status" | "called" | "queue";

function outcomeTone(connectivity: string | null, interest: string | null): "success" | "warning" | "danger" | "info" | "neutral" {
  if (interest && ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_COUNSELLING", "WANTS_DEMO"].includes(interest)) return "success";
  if (interest && ["NOT_INTERESTED", "DO_NOT_CONTACT", "ALREADY_ENROLLED_ELSEWHERE", "WRONG_AUDIENCE"].includes(interest)) return "danger";
  if (interest === "NEEDS_PARENT_DISCUSSION" || interest === "CALLBACK_REQUESTED") return "info";
  if (connectivity === "CONNECTED") return "info";
  if (connectivity) return "warning";
  return "neutral";
}

function fmtTimeIst(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function WorkspacePage() {
  const { showToast } = useUi();
  const [data, setData] = useState<WorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [tab, setTab] = useState<DeskTab>("status");
  const [progressView, setProgressView] = useState<"daily" | "weekly" | "monthly">("daily");

  const [requestCount, setRequestCount] = useState("10");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [districts, setDistricts] = useState<{ district: string; unassigned: number }[]>([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("crm_preferred_district");
      if (saved) setSelectedDistrict(saved);
    } catch {}
  }, []);

  const handleDistrictChange = (val: string) => {
    setSelectedDistrict(val);
    try {
      if (val) window.localStorage.setItem("crm_preferred_district", val);
      else window.localStorage.removeItem("crm_preferred_district");
    } catch {}
  };

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, distRes] = await Promise.all([
        apiFetch<WorkspaceResponse>("/api/v1/workspace"),
        apiFetch<{ districts: { district: string; unassigned: number }[] }>("/api/v1/leads/districts").catch(() => ({ districts: [] })),
      ]);
      setData(res);
      const available=distRes.districts.filter(d=>d.unassigned>0);
      setDistricts(available);
      setSelectedDistrict(current=>available.some(d=>d.district===current) ? current : "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
    const timer = setInterval(() => {
      if (!document.hidden) void loadWorkspace();
    }, 30000);
    return () => clearInterval(timer);
  }, [loadWorkspace]);

  const handleSetAvailability = async (status: "ONLINE" | "ON_BREAK" | "OFFLINE") => {
    setBusyAction(true);
    try {
      await apiFetch("/api/v1/auth/availability", {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      showToast({ title: `Status set to ${formatEnumLabel(status)}`, tone: "success" });
      await loadWorkspace();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Could not update availability",
        tone: "error",
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRequestLeads = async () => {
    setBusyAction(true);
    setError(null);
    try {
      const res = await apiFetch<{ autoAssigned?: boolean; assignedCount?: number; district?: string | null }>(
        "/api/v1/lead-requests",
        {
          method: "POST",
          body: JSON.stringify({
            requestedCount: Number(requestCount),
            district: selectedDistrict || null,
          }),
        },
      );
      if (res.autoAssigned && (res.assignedCount ?? 0) > 0) {
        showToast({
          title: `Assigned ${res.assignedCount} new students${res.district ? ` from ${res.district}` : ""}!`,
          tone: "success",
        });
      } else {
        showToast({
          title: `Requested ${requestCount} more leads (queued for team lead review)`,
          tone: "success",
        });
      }
      await loadWorkspace();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not request leads";
      setError(msg);
      showToast({ title: msg, tone: "error" });
    } finally {
      setBusyAction(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="crm-card">
        <LoadingRows rows={6} />
      </div>
    );
  }

  if (error && !data) {
    return <ErrorNotice message={error} onRetry={loadWorkspace} />;
  }

  if (!data) return null;

  const status = data.agent.availabilityStatus;
  const m = data.mobile;
  const pc = data.pipelineCounts ?? {
    remaining: data.today.pendingUntouched,
    contacted: data.today.contactedTotal,
    interested: data.today.interestedToday,
    parentDiscussion: 0,
    ready: m.ready,
    notConnected: 0,
    declined: 0,
    admitted: data.today.admissionsToday,
  };
  const recentCalls = data.recentCallsToday ?? [];
  const completedRatio =
    data.agent.dailyCallTarget > 0
      ? Math.min(100, Math.round((data.today.callsCompletedToday / data.agent.dailyCallTarget) * 100))
      : 0;
  const readyToFetch = data.leadQuota.eligibleForMoreLeads && !data.leadQuota.hasPendingRequest;
  const totalUnassigned = districts.reduce((s, d) => s + d.unassigned, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-6 lg:space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-slate-100">
            My day{data.agent.role === "SUPERVISOR" ? " · Team Lead" : ""}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {data.agent.name} · {data.today.assignedActive} active students {data.agent.role === "SUPERVISOR" ? "in team view" : "assigned"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {data.agent.role === "SUPERVISOR" && (
            <>
              <Link
                href="/team-lead"
                className="inline-flex h-8 items-center rounded-lg border border-blue-300 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
              >
                Team desk
              </Link>
              <Link
                href="/assignments"
                className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Assign
              </Link>
            </>
          )}
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            {(
              [
                { id: "ONLINE", label: "Online", icon: Radio, active: "bg-emerald-600 text-white" },
                { id: "ON_BREAK", label: "Break", icon: Coffee, active: "bg-amber-500 text-slate-950" },
                { id: "OFFLINE", label: "Off", icon: WifiOff, active: "bg-slate-800 text-white dark:bg-slate-700" },
              ] as const
            ).map(({ id, label, icon: Icon, active }) => (
              <button
                key={id}
                type="button"
                disabled={busyAction}
                onClick={() => handleSetAvailability(id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  status === id ? active : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadWorkspace}
            aria-label="Refresh workspace"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadWorkspace} />}

      {/* Overdue Alert Banner (only shown when action needed) */}
      {m.overdue > 0 && (
        <Link
          href="/follow-ups?bucket=overdue"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            {pluralize(m.overdue, "overdue callback")} need attention
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] underline">
            Open <ArrowRight className="h-3 w-3" />
          </span>
        </Link>
      )}

      {/* Primary Hero Card: Daily / Weekly / Monthly Progress + Primary Action */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-950 via-[#0f1d3d] to-[#172f6d] p-4 text-white shadow-lg sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-white/10 p-0.5 text-[11px] font-semibold">
            {(["daily", "weekly", "monthly"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setProgressView(w)}
                className={`rounded-lg px-2.5 py-1 capitalize transition-colors ${
                  progressView === w ? "bg-white text-slate-950" : "text-slate-200 hover:text-white"
                }`}
              >
                {w === "daily" ? "Today" : w === "weekly" ? "7 Days" : "30 Days"}
              </button>
            ))}
          </div>
          {data.progress && (
            <span className="text-[11px] text-blue-200">
              {data.progress[progressView].autoLogPct}% Android verified · {data.progress[progressView].visits} visits · ₹{data.progress[progressView].revenueInr.toLocaleString("en-IN")}
            </span>
          )}
        </div>
        {(() => {
          const p = data.progress?.[progressView];
          const callsVal = p ? p.calls : data.today.callsCompletedToday;
          const targetVal =
            progressView === "daily"
              ? data.agent.dailyCallTarget
              : progressView === "weekly"
                ? data.agent.dailyCallTarget * 6
                : data.agent.dailyCallTarget * 26;
          const pct = targetVal > 0 ? Math.min(100, Math.round((callsVal / targetVal) * 100)) : 0;
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium tracking-wide text-blue-200 uppercase">
                    {progressView === "daily" ? "Today's Progress" : progressView === "weekly" ? "Weekly Progress (7 Days)" : "Monthly Progress (30 Days)"}
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums sm:text-3xl">{callsVal}</span>
                    <span className="text-xs text-slate-300">
                      / {targetVal} calls ({pct}%)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center sm:gap-3">
                  {[
                    { label: "Conn.", value: p ? p.connected : data.today.connectedToday, color: "text-sky-300" },
                    { label: "Int.", value: p ? p.interested : data.today.interestedToday, color: "text-emerald-300" },
                    { label: "Talk m", value: p ? p.talkMinutes : data.today.talkMinutesToday, color: "text-amber-300" },
                    { label: "Admit", value: p ? p.enrolled : data.today.admissionsToday, color: "text-teal-300" },
                  ].map((k) => (
                    <div key={k.label} className="rounded-xl bg-white/8 px-2.5 py-1.5 backdrop-blur-xs">
                      <div className={`text-sm font-bold tabular-nums sm:text-base ${k.color}`}>{k.value}</div>
                      <div className="text-[10px] text-slate-300">{k.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-[width] duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </>
          );
        })()}

        {/* Action Slot: Call Next Student OR Instant District Auto-Assign */}
        <div className="mt-4 border-t border-white/10 pt-4">
          {data.today.pendingUntouched > 0 ? (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-300">
                  {data.today.pendingUntouched} untouched student{data.today.pendingUntouched === 1 ? "" : "s"} left in your queue
                </div>
                {data.nextLead && (
                  <div className="mt-0.5 truncate text-xs text-slate-200">
                    Next: <strong>{data.nextLead.studentName}</strong> ·{" "}
                    <span className="mono-code text-slate-300">{data.nextLead.primaryPhoneDisplay}</span>
                    {data.nextLead.city ? ` · ${data.nextLead.city}` : ""}
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <Link
                  href="/dialer"
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 sm:flex-initial sm:text-sm"
                >
                  <PhoneCall className="h-4 w-4" />
                  Start Calling ({data.today.pendingUntouched})
                </Link>
                <Link
                  href="/follow-ups"
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  <CalendarClock className="h-4 w-4" />
                  {data.today.pendingFollowUps}
                </Link>
              </div>
            </div>
          ) : data.agent.role !== "TELECALLER" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
              <span>All leads in view have outcomes logged.</span>
              <div className="flex gap-2">
                <Link
                  href="/team-lead"
                  className="inline-flex h-10 items-center rounded-xl bg-emerald-500 px-4 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Team Desk &amp; Assign
                </Link>
                <Link
                  href="/assignments"
                  className="inline-flex h-10 items-center rounded-xl border border-white/20 bg-white/10 px-4 font-semibold text-white hover:bg-white/20"
                >
                  All Pools
                </Link>
              </div>
            </div>
          ) : readyToFetch ? (
            <>
            {data.leadQuota.atCapacity && <p className="mb-2 text-xs text-amber-200">{data.leadQuota.eligibilityReason}</p>}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-emerald-300">
                Pick a district, then request 10 or 20 students.
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={selectedDistrict}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  disabled={busyAction}
                  aria-label="Choose district zone"
                  className="h-11 min-w-0 sm:flex-1 rounded-xl border border-white/20 bg-slate-900/90 px-3 text-xs font-semibold text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="">
                    Any District ({totalUnassigned.toLocaleString("en-IN")})
                  </option>
                  {districts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district === "(UNSPECIFIED)" ? "District unknown" : d.district} ({d.unassigned.toLocaleString("en-IN")})
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <select
                    value={requestCount}
                    onChange={(e) => setRequestCount(e.target.value)}
                    disabled={busyAction}
                    aria-label="Batch size"
                    className="h-11 w-24 shrink-0 rounded-xl border border-white/20 bg-slate-900/90 px-3 text-xs font-semibold text-white"
                  >
                    <option value="10">10</option>
                    <option value="20">20</option>
                  </select>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleRequestLeads}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:flex-initial"
                  >
                    <PlusCircle className="h-4 w-4 shrink-0" />
                    {busyAction ? "Requesting…" : data.leadQuota.atCapacity ? "Request review" : `Get ${requestCount} students`}
                  </button>
                </div>
              </div>
            </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-amber-200">
              <span>{data.leadQuota.eligibilityReason}</span>
              {data.leadQuota.hasPendingRequest && <Badge tone="warning">Pending Review</Badge>}
            </div>
          )}
        </div>
      </section>

      {/* Clean Mobile-First Tabs: Status Breakdown | Who I Called Today | Up Next */}
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: "status", label: "By Status", icon: Users },
            { id: "called", label: `Calls today (${data.today.callsCompletedToday})`, icon: CheckCircle2 },
            { id: "queue", label: `Queue (${data.queue.length})`, icon: PhoneCall },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition ${
              tab === id
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: Clear Pending vs Contacted Breakdown */}
      {tab === "status" && (
        <div className="space-y-4">
          <StatusGroup
            title="Pending to Call"
            items={[
              { label: "Pending to call", value: pc.remaining, sub: "No outcome yet", href: "/leads?pipeline=remaining", icon: Clock, tone: "border-l-amber-500 text-amber-700 dark:text-amber-300" },
              { label: "Callbacks", value: data.today.pendingFollowUps, sub: "Due next 24h", href: "/follow-ups", icon: CalendarClock, tone: "border-l-blue-500 text-blue-700 dark:text-blue-300" },
              { label: "Not connected", value: pc.notConnected, sub: "Retry later", href: "/leads?pipeline=not_connected", icon: PhoneMissed, tone: "border-l-orange-500 text-orange-700 dark:text-orange-300" },
            ]}
          />
          <StatusGroup
            title="Call results"
            items={[
              { label: "Calls logged", value: pc.contacted, sub: "Saved outcome", href: "/leads?pipeline=contacted", icon: CheckCircle2, tone: "border-l-slate-500 text-slate-700 dark:text-slate-300" },
              { label: "Interested", value: pc.interested, sub: "Warm / hot", href: "/leads?pipeline=interested", icon: Flame, tone: "border-l-emerald-500 text-emerald-700 dark:text-emerald-300" },
              { label: "Parent Call", value: pc.parentDiscussion, sub: "Need guardian", href: "/leads?pipeline=parent_discussion", icon: Users, tone: "border-l-indigo-500 text-indigo-700 dark:text-indigo-300" },
              { label: "Ready for form", value: pc.ready, sub: "Fill when ready", href: "/leads?pipeline=ready", icon: GraduationCap, tone: "border-l-sky-500 text-sky-700 dark:text-sky-300" },
            ]}
          />
          <StatusGroup
            title="Closed & Payments"
            items={[
              { label: "Not interested", value: pc.declined, sub: "Declined / other", href: "/leads?pipeline=declined", icon: XCircle, tone: "border-l-rose-500 text-rose-700 dark:text-rose-300" },
              { label: "Visits Today", value: m.visits, sub: "Campus walk-ins", href: "/visits?filter=today", icon: MapPin, tone: "border-l-violet-500 text-violet-700 dark:text-violet-300" },
              { label: "Receipts", value: m.receipts, sub: "Pending check", href: "/payments", icon: ReceiptIndianRupee, tone: "border-l-teal-500 text-teal-700 dark:text-teal-300" },
              { label: "Admitted", value: pc.admitted, sub: "Confirmed", href: "/admissions", icon: GraduationCap, tone: "border-l-emerald-600 text-emerald-700 dark:text-emerald-300" },
            ]}
          />

          {/* Compact Recent Incentive & EOD Bar */}
          <div className="crm-card flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              Revenue: <strong className="text-slate-900 dark:text-white">₹{m.revenue.toLocaleString("en-IN")}</strong> · Est. Incentive:{" "}
              <strong className="text-emerald-700 dark:text-emerald-400">₹{m.incentive.toLocaleString("en-IN")}</strong>
            </span>
            <Link href="/eod" className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
              My EOD Summary →
            </Link>
          </div>
        </div>
      )}

      {/* TAB 2: Who I Contacted Today */}
      {tab === "called" && (
        <div className="crm-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-default)] px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent calls on assigned students
            </h2>
            <Link href="/calls" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
              Full Log →
            </Link>
          </div>
          {recentCalls.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No calls on your current students today.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)]">
              {recentCalls.map((c) => (
                <Link
                  key={c.id}
                  href={`/leads/${c.leadId}`}
                  className="block px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {c.studentName}
                        </span>
                        {c.courseCode && <Badge tone="neutral">{c.courseCode}</Badge>}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="mono-code">{c.primaryPhoneDisplay}</span>
                        {c.whoSpoke && c.whoSpoke !== "UNKNOWN" ? ` · Spoke: ${formatEnumLabel(c.whoSpoke)}` : ""}
                        {c.durationSeconds > 0 ? ` · ${Math.max(1, Math.round(c.durationSeconds / 60))}m` : ""}
                        {c.district ? ` · ${c.district}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={outcomeTone(c.connectivity, c.interest)}>
                        {formatEnumLabel(c.interest ?? c.connectivity)}
                      </Badge>
                      <span className="text-[10px] text-slate-400">{fmtTimeIst(c.startedAt)} IST</span>
                    </div>
                  </div>
                  {c.notes && (
                    <p className="mt-1.5 line-clamp-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                      {c.notes}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Upcoming Priority Queue */}
      {tab === "queue" && (
        <div className="crm-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-default)] px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Up Next in Queue ({data.queue.length})
            </h2>
            <Link href="/dialer" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
              Open Call List →
            </Link>
          </div>
          {data.queue.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Queue is empty"
                description="Pick a district zone in the card above to load your next 10 or 20 students."
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-default)]">
              {data.queue.map((lead) => (
                <Link
                  key={lead.id}
                  href={`/leads/${lead.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {lead.studentName}
                      </span>
                      <Badge tone="info">{lead.courseCode ?? "Gen"}</Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="mono-code">{lead.primaryPhoneDisplay}</span> · {lead.preferredLanguage}
                      {lead.city ? ` · ${lead.city}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {lead.leadScore}
                    </span>
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <PhoneCall className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Recent Batch History (collapsed cleanly so mobile stays crisp) */}
      {data.recentRequests.length > 0 && (
        <details className="crm-card px-4 py-3 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
            Recent Batch Assignments ({data.recentRequests.length})
          </summary>
          <div className="mt-2.5 space-y-2 border-t border-[var(--border-default)] pt-2.5">
            {data.recentRequests.slice(0, 5).map((req) => (
              <div key={req.id} className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>
                  {req.requestedCount} asked{req.status === "APPROVED" ? ` · ${req.assignedCount} assigned` : ""}
                </span>
                <Badge tone={req.status === "APPROVED" ? "success" : req.status === "REJECTED" ? "danger" : "warning"}>
                  {formatEnumLabel(req.status)}
                </Badge>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function StatusGroup({
  title,
  items,
}: {
  title: string;
  items: {
    label: string;
    value: number;
    sub: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
  }[];
}) {
  return (
    <section className="space-y-2">
      <h2 className="px-0.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
        {title}
      </h2>
      <div className={`grid grid-cols-2 gap-2.5 ${items.length >= 4 ? "lg:grid-cols-4" : "sm:grid-cols-3"}`}>
        {items.map(({ label, value, sub, href, icon: Icon, tone }) => (
          <Link
            key={label}
            href={href}
            className={`crm-card flex items-center justify-between gap-2 border-l-4 p-3.5 transition hover:shadow-sm active:scale-[0.99] ${tone}`}
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</div>
              <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">{sub}</div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              <Icon className="h-3.5 w-3.5 opacity-60" />
              <span className="text-xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">
                {value}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
