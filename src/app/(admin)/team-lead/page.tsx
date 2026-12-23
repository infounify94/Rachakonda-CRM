"use client";
import { StudentPipeline } from "@/components/StudentPipeline";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  Flame,
  GitBranch,
  IndianRupee,
  LayoutDashboard,
  MessageSquareText,
  RefreshCw,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatDurationCompact } from "@/lib/android-timing";
import { formatEnumLabel, OBJECTION_TAG_OPTIONS, ROLE_LABELS } from "@/lib/crm-constants";
import { formatIstDateInput } from "@/lib/date-ist";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { HandoverButton } from "@/components/HandoverModal";
import { QuickAssignButton } from "@/components/QuickAssignModal";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";
import type { UserRole } from "@prisma/client";

interface TeamLeadData {
  reportDate: string;
  reportToDate?: string;
  spanDays?: number;
  teams: { id: string; name: string }[];
  assignableCallers?: { id: string; name: string; role: string }[];
  summary: {
    admissionsToday: number;
    callerCount: number;
    callsToday: number;
    connectedToday: number;
    talkSeconds?: number;
    ringingSeconds?: number;
    visitsToday: number;
    pendingFeePreChecks: number;
    overdueCallbacksCount: number;
    tlEodSubmitted: boolean;
  };
  callers: {
    id: string;
    name: string;
    role: string;
    availabilityStatus: string;
    admissionsToday: number;
    dailyCallTarget: number;
    callsToday: number;
    connectedToday: number;
    connectRatePct: number;
    interestedToday: number;
    talkSeconds?: number;
    ringingSeconds?: number;
    avgTalkSeconds?: number;
    autoLogPct?: number;
    lockedPendingLeads: number;
    untouched?: number;
    warm?: number;
    overdue?: number;
    notConnected?: number;
    idleWithWork?: boolean;
    eodSubmitted: boolean;
  }[];
  liveFeed: {
    id: string;
    leadId: string;
    leadCode: string;
    studentName: string;
    courseCode: string | null;
    isUrgent: boolean;
    agentName: string;
    agentRole?: UserRole;
    connectivity: string | null;
    interest: string | null;
    talkSeconds?: number;
    ringingSeconds?: number;
    timingSource?: string;
    objectionTags: string[];
    notes: string | null;
    startedAt: string;
  }[];
  todayVisits: {
    id: string;
    leadId: string;
    studentName: string;
    leadCode: string;
    courseCode: string | null;
    scheduledAt: string;
    centreName: string;
    status: string;
    bookedByName: string;
  }[];
  pendingFees: {
    id: string;
    leadId: string;
    studentName: string;
    leadCode: string;
    courseCode: string | null;
    amountInr: number;
    utrReference: string | null;
    uploadedByName: string;
    hasReceiptFile: boolean;
    createdAt: string;
  }[];
  objections: { code: string; count: number }[];
}

const OBJECTION_LABEL_MAP = new Map(OBJECTION_TAG_OPTIONS.map((o) => [o.code, o.label]));

export default function TeamLeadDashboardPage() {
  const { showToast } = useUi();
  const [data, setData] = useState<TeamLeadData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [eodNotes, setEodNotes] = useState("");
  const [submittingEod, setSubmittingEod] = useState(false);
  const [range, setRange] = useState<"today" | "yesterday" | "7d" | "30d">("today");

  const getRangeDates = (r: "today" | "yesterday" | "7d" | "30d") => {
    const shift = (daysAgo: number) => formatIstDateInput(new Date(Date.now() - daysAgo * 86_400_000));
    if (r === "yesterday") return { from: shift(1), to: shift(1) };
    if (r === "7d") return { from: shift(6), to: shift(0) };
    if (r === "30d") return { from: shift(29), to: shift(0) };
    return { from: shift(0), to: shift(0) };
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { from, to } = getRangeDates(range);
      const res = await apiFetch<TeamLeadData>(`/api/v1/team-lead?from=${from}&to=${to}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load Team Lead desk");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load();
    const timer=setInterval(()=>{if(!document.hidden) void load()},30000);
    const refresh=()=>{if(!document.hidden) void load()};
    document.addEventListener("visibilitychange",refresh);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
  }, [load]);

  const handleFeeCheck = async (id: string, action: "TL_VERIFY" | "REJECT") => {
    setBusyId(id);
    try {
      await apiFetch(`/api/v1/payments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      showToast({
        title: action === "TL_VERIFY" ? "Pre-checked & sent to Admin Manager" : "Receipt rejected",
        tone: action === "TL_VERIFY" ? "success" : "info",
      });
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Action failed",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitTeamEod = async () => {
    setSubmittingEod(true);
    try {
      await apiFetch("/api/v1/eod-reports", {
        method: "POST",
        body: JSON.stringify({
          summaryNotes: eodNotes.trim() || "Team EOD reviewed & submitted by Team Lead",
        }),
      });
      showToast({ title: "Team EOD report submitted to Admin Manager", tone: "success" });
      setEodNotes("");
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Failed to submit EOD",
        tone: "error",
      });
    } finally {
      setSubmittingEod(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="crm-card">
        <LoadingRows rows={7} />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorNotice message={error ?? "Unable to load Team Lead desk"} onRetry={load} />;
  }

  const s = data.summary;
  const maxObj = Math.max(1, ...(data.objections.map((o) => o.count) || [1]));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <LayoutDashboard className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Team admissions & calls
            </h1>
            <Badge tone="success">Floor Supervision & Coaching</Badge>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {data.teams.map((t) => t.name).join(", ") || "No team assigned"} · Review calls, visits and admission progress
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 text-[11px] font-semibold">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7d" },
                { id: "30d", label: "30d" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                  range === opt.id ? "bg-blue-600 text-white" : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <QuickAssignButton
            callers={data.assignableCallers ?? data.callers.filter((c) => ["TELECALLER", "COUNSELLOR"].includes(c.role))}
            onDone={load}
            label="Assign Leads"
          />
          <Link
            href="/follow-ups?bucket=overdue"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
          >
            <Flame className="h-3.5 w-3.5" />
            Overdue ({s.overdueCallbacksCount})
          </Link>
          <Link
            href="/assignments"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <GitBranch className="h-3.5 w-3.5" />
            All Pools
          </Link>
          <button
            type="button"
            onClick={load}
            aria-label="Refresh Team Lead desk"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <StudentPipeline refresh={data} />
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Link href="/admissions?days=1"><StatTile label="Admissions today" value={s.admissionsToday} tone="emerald" /></Link>
        <StatTile
          label={range === "today" ? "Calls today" : `Calls (${range})`}
          value={s.callsToday}
          sub={`${s.connectedToday} connected · ${formatDurationCompact(s.talkSeconds ?? 0)} talk`}
          tone="blue"
        />
        <StatTile
          label="Overdue Alerts"
          value={s.overdueCallbacksCount}
          tone={s.overdueCallbacksCount > 0 ? "rose" : "emerald"}
        />
        <StatTile label="Talk Time" value={formatDurationCompact(s.talkSeconds ?? 0)} sub={(s.ringingSeconds ?? 0) > 0 ? `${formatDurationCompact(s.ringingSeconds ?? 0)} ring excl.` : "Excludes ringing"} tone="emerald" />
        <StatTile label="Payment reviews" value={s.pendingFeePreChecks} sub={`${s.visitsToday} visits`} tone="amber" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Caller Scorecards + ₹2,500 Pre-Check + Today's Visits */}
        <div className="space-y-5 lg:col-span-7">
          {/* Caller-Wise Performance — Mobile Cards + Desktop Table */}
          <div className="crm-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3.5">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Caller Performance &amp; Absent Handover
              </h2>
              <span className="text-[11px] text-slate-500">Tap Handover if someone is absent</span>
            </div>

            {/* Mobile Scorecard Cards (no right swipe) */}
            <div className="divide-y divide-[var(--border-default)] md:hidden">
              {data.callers.map((c) => (
                <article key={c.id} className="space-y-2.5 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
                        {c.idleWithWork && <Badge tone="danger">Idle · Absent?</Badge>}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {c.interestedToday} interested · {c.eodSubmitted ? "EOD Done" : "EOD Pending"}
                      </p>
                    </div>
                    <Badge
                      tone={
                        c.availabilityStatus === "ONLINE"
                          ? "success"
                          : c.availabilityStatus === "ON_BREAK"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {formatEnumLabel(c.availabilityStatus)}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-4 gap-2 rounded-lg bg-[var(--bg-subtle)] p-2 text-center text-[11px]">
                    <div>
                      <div className="font-bold tabular-nums">{c.callsToday}/{c.dailyCallTarget}</div>
                      <div className="text-[10px] text-slate-500">Calls</div>
                    </div>
                    <div>
                      <div className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatDurationCompact(c.talkSeconds ?? 0)}</div>
                      <div className="text-[10px] text-slate-500">Talk</div>
                    </div>
                    <div>
                      <div className="font-bold tabular-nums">{c.lockedPendingLeads}</div>
                      <div className="text-[10px] text-slate-500">Open</div>
                    </div>
                    <div>
                      <div className="font-bold tabular-nums">{c.connectRatePct}%</div>
                      <div className="text-[10px] text-slate-500">Conn</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1 text-[10px] font-semibold">
                      {(c.untouched ?? 0) > 0 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{c.untouched} new</span>}
                      {(c.warm ?? 0) > 0 && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">{c.warm} warm</span>}
                      {(c.overdue ?? 0) > 0 && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">{c.overdue} overdue</span>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {["TELECALLER", "COUNSELLOR"].includes(c.role) && (
                        <QuickAssignButton
                          targetAgentId={c.id}
                          targetAgentName={c.name}
                          callers={data.assignableCallers ?? data.callers.filter((x) => ["TELECALLER", "COUNSELLOR"].includes(x.role))}
                          onDone={load}
                          label="Assign"
                          compact
                        />
                      )}
                      {c.lockedPendingLeads > 0 && ["TELECALLER", "COUNSELLOR"].includes(c.role) && (
                        <HandoverButton
                          agentId={c.id}
                          agentName={c.name}
                          teammates={data.callers.map((x) => ({ id: x.id, name: x.name, role: x.role, isActive: true }))}
                          onDone={load}
                          label="Cover"
                          compact
                        />
                      )}
                      <Link
                        href={`/calls?agentId=${c.id}`}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold dark:border-slate-700"
                      >
                        Calls
                      </Link>
                      <Link
                        href={`/urgent?agentId=${c.id}`}
                        className="rounded-lg border border-blue-300 px-2 py-1 text-[11px] font-semibold text-blue-600 dark:border-blue-700 dark:text-blue-400"
                      >
                        Inspect
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Caller</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Calls</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Talk</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Queue</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {data.callers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</span>
                          {c.role !== "TELECALLER" && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {ROLE_LABELS[c.role as UserRole]}
                            </span>
                          )}
                          {c.idleWithWork && <Badge tone="danger">Idle</Badge>}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {c.connectedToday} conn ({c.connectRatePct}%) · {c.interestedToday} int. · {c.eodSubmitted ? "EOD Done" : "EOD Pending"}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Badge
                          tone={
                            c.availabilityStatus === "ONLINE"
                              ? "success"
                              : c.availabilityStatus === "ON_BREAK"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {formatEnumLabel(c.availabilityStatus)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
                        <Link className="text-blue-500 hover:underline" href={`/calls?agentId=${c.id}`}>{c.callsToday} / {c.dailyCallTarget}</Link>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">{formatDurationCompact(c.talkSeconds ?? 0)}</div>
                        {(c.ringingSeconds ?? 0) > 0 && <div className="text-[10px] text-slate-500">{formatDurationCompact(c.ringingSeconds ?? 0)} ring</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold">{c.lockedPendingLeads}</div>
                        <div className="text-[10px] text-slate-500">
                          {c.untouched ?? 0} new
                          {(c.warm ?? 0) > 0 ? ` · ${c.warm} warm` : ""}
                          {(c.overdue ?? 0) > 0 ? ` · ${c.overdue}!` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {["TELECALLER", "COUNSELLOR"].includes(c.role) && (
                            <QuickAssignButton
                              targetAgentId={c.id}
                              targetAgentName={c.name}
                              callers={data.assignableCallers ?? data.callers.filter((x) => ["TELECALLER", "COUNSELLOR"].includes(x.role))}
                              onDone={load}
                              label="Assign"
                              compact
                            />
                          )}
                          {c.lockedPendingLeads > 0 && ["TELECALLER", "COUNSELLOR"].includes(c.role) && (
                            <HandoverButton
                              agentId={c.id}
                              agentName={c.name}
                              teammates={data.callers.map((x) => ({ id: x.id, name: x.name, role: x.role, isActive: true }))}
                              onDone={load}
                              label="Cover"
                              compact
                            />
                          )}
                          <Link
                            href={`/urgent?agentId=${c.id}`}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-blue-600 hover:border-blue-500 dark:border-slate-700 dark:text-blue-400"
                          >
                            Inspect
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Initial ₹2,500 Fee Pre-Check */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <IndianRupee className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Initial ₹2,500 Fee Pre-Check ({data.pendingFees.length})
                </h2>
              </div>
              <Link href="/payments" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                Full Queue
              </Link>
            </div>
            <div className="divide-y divide-[var(--border-default)]">
              {data.pendingFees.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                  All uploaded ₹2,500 receipts are verified!
                </div>
              ) : (
                data.pendingFees.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.studentName} ({p.courseCode ?? "Course"})
                      </div>
                      <div className="text-[11px] text-slate-500">
                        ₹{p.amountInr.toLocaleString("en-IN")} · UTR:{" "}
                        <span className="mono-code">{p.utrReference ?? "—"}</span> · By {p.uploadedByName}
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      {p.hasReceiptFile && (
                        <a
                          href={`/api/v1/payments/${p.id}/receipt`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-medium dark:border-slate-700"
                        >
                          View
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => handleFeeCheck(p.id, "TL_VERIFY")}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        Send to Admin
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => handleFeeCheck(p.id, "REJECT")}
                        className="rounded-lg border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-300"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Today's Institute Visit Follow-Up */}
          <div className="crm-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Today&apos;s Institute Visits ({data.todayVisits.length})
                </h2>
              </div>
              <Link href="/visits?filter=today" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                All Visits
              </Link>
            </div>
            {data.todayVisits.length === 0 ? (
              <p className="text-xs text-slate-500">No campus walk-ins scheduled for today.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {data.todayVisits.map((v) => (
                  <Link
                    key={v.id}
                    href={`/leads/${v.leadId}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 hover:border-blue-400"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {v.studentName}
                      </span>{" "}
                      <span className="text-slate-500">({v.courseCode ?? "Gen"}) · {v.centreName}</span>
                      <div className="text-[11px] text-slate-500">Booked by {v.bookedByName}</div>
                    </div>
                    <Badge tone={v.status === "ATTENDED" ? "success" : v.status === "NO_SHOW" ? "danger" : "info"}>
                      {formatEnumLabel(v.status)}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Recent call results + Objections + Submit Team EOD */}
        <div className="space-y-5 lg:col-span-5">
          {/* Recent call results */}
          <div className="crm-card p-5">
            <div className="mb-3 flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-blue-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Recent call results
              </h2>
            </div>
            {data.liveFeed.length === 0 ? (
              <p className="text-xs text-slate-500">No calls logged by your team yet.</p>
            ) : (
              <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1 text-xs">
                {data.liveFeed.map((item) => (
                  <Link
                    key={item.id}
                    href={`/leads/${item.leadId}`}
                    className={`block rounded-xl border p-3 transition-colors hover:border-blue-400 ${
                      item.isUrgent
                        ? "border-rose-300/80 bg-rose-50/40 dark:border-rose-800/60 dark:bg-rose-950/20"
                        : "border-[var(--border-default)] bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.studentName}
                        {item.isUrgent && (
                          <span className="ml-1.5 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                            URGENT
                          </span>
                        )}
                      </span>
                      <Badge tone={item.connectivity === "CONNECTED" ? "success" : "warning"}>
                        {formatEnumLabel(item.interest ?? item.connectivity)}
                      </Badge>
                    </div>
                    {item.notes && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">
                        {item.notes}
                      </p>
                    )}
                    {item.objectionTags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {item.objectionTags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                          >
                            {OBJECTION_LABEL_MAP.get(t) ?? formatEnumLabel(t)}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                      <span>
                        <strong>{item.agentName}</strong>
                        {(item.talkSeconds ?? 0) > 0 ? ` · Talk ${formatDurationCompact(item.talkSeconds ?? 0)}` : ""}
                        {(item.ringingSeconds ?? 0) > 0 ? ` (${formatDurationCompact(item.ringingSeconds ?? 0)} ring excl.)` : ""}
                        {item.timingSource === "ANDROID_LOG" ? " · Android" : ""}
                      </span>
                      <span>{new Date(item.startedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Daily Objection Counter */}
          <div className="crm-card p-5">
            <div className="mb-3 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Daily Objection Counter
              </h2>
            </div>
            {data.objections.length === 0 ? (
              <p className="text-xs text-slate-500">No objection tags logged yet today.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {data.objections.map((obj) => (
                  <div key={obj.code} className="space-y-1">
                    <div className="flex justify-between">
                      <span>{OBJECTION_LABEL_MAP.get(obj.code) ?? formatEnumLabel(obj.code)}</span>
                      <span className="font-bold tabular-nums">{obj.count}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.round((obj.count / maxObj) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* One-Click Team EOD Submission */}
          <div className="crm-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Submit Team EOD to Admin
                </h2>
              </div>
              {s.tlEodSubmitted && <Badge tone="success">Submitted</Badge>}
            </div>
            <textarea
              rows={2}
              value={eodNotes}
              onChange={(e) => setEodNotes(e.target.value)}
              placeholder="Highlights, caller coaching actions, or ₹2,500 fee blockers for Admin Manager…"
              className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={submittingEod}
              onClick={handleSubmitTeamEod}
              className="h-10 w-full rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {submittingEod ? "Submitting…" : s.tlEodSubmitted ? "Update Team EOD Summary" : "Submit Daily Team EOD"}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Summary Strip */}
      <div className="crm-card flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs font-semibold text-slate-700 dark:text-slate-200">
        <span>
          TL View: {data.teams.map((t) => t.name).join(", ") || "Team"} | {s.callerCount} Callers |{" "}
          {s.callsToday} Calls | {s.visitsToday} Visits
        </span>
        <span className="text-slate-500">{data.reportDate} (IST)</span>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone: "blue" | "emerald" | "amber" | "rose" | "slate";
}) {
  const border = {
    blue: "border-l-blue-600",
    emerald: "border-l-emerald-600",
    amber: "border-l-amber-500",
    rose: "border-l-rose-600",
    slate: "border-l-slate-400",
  }[tone];
  return (
    <div className={`crm-card border-l-4 p-4 ${border}`}>
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{sub}</div>}
    </div>
  );
}
