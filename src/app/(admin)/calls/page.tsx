"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Building2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  IndianRupee,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatDurationCompact } from "@/lib/android-timing";
import { CONNECTIVITY_DISPOSITIONS, ROLE_LABELS, formatEnumLabel } from "@/lib/crm-constants";
import { formatIstDateInput } from "@/lib/date-ist";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";
import type { UserRole } from "@prisma/client";

interface HourlyRow {
  agentId: string;
  agentName: string;
  role: UserRole;
  availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  firstCallAt: string | null;
  lastCallAt: string | null;
  totalCalls: number;
  connectedCalls: number;
  interestedCount: number;
  talkSeconds: number;
  ringingSeconds: number;
  avgTalkSeconds: number;
  androidVerifiedCount: number;
  fallbackCount: number;
  autoLogPct: number;
  shortCallsCount: number;
  maxIdleGapMinutes: number;
  breakMinutes: number;
  hourly: Record<number, { total: number; connected: number }>;
}

interface CallLogRow {
  id: string;
  leadId: string;
  leadCode: string;
  studentName: string;
  courseCode: string | null;
  dialedPhoneDisplay: string;
  dialedNumberType: string;
  agentName: string;
  agentRole: UserRole;
  whoSpoke: string;
  callStatus: string;
  connectivityDisposition: string | null;
  interestDisposition: string | null;
  connectedDurationSeconds: number;
  ringingSeconds: number;
  shortCall: boolean;
  timingSource: "ANDROID_LOG" | "ANDROID_FALLBACK" | "MANUAL";
  fallbackReason: string | null;
  agentNotes: string | null;
  isSandbox: boolean;
  startedAt: string;
  androidTiming: boolean;
  endedAt: string | null;
  submittedAt: string;
}

interface ActivityItem {
  id: string;
  type: "call" | "visit" | "form" | "payment" | "eod";
  timestamp: string;
  actorName: string;
  title: string;
  subtitle: string;
  leadId?: string;
  badge?: string;
}

interface Summary {
  totalCalls: number;
  connectedCalls: number;
  connectRatePct: number;
  interestedCount: number;
  talkSeconds: number;
  ringingSeconds: number;
  avgTalkSeconds: number;
  androidVerifiedCount: number;
  fallbackCount: number;
  autoLogPct: number;
  shortCallsCount: number;
  maxIdleGapMinutes: number;
  breakMinutes: number;
  visitsCount: number;
  formsCount: number;
  paymentsCount: number;
  eodsCount: number;
}

interface ReportsResponse {
  date: string;
  from: string;
  to: string;
  spanDays: number;
  isSingleDay: boolean;
  canExport: boolean;
  isManager: boolean;
  summary: Summary;
  hours: number[];
  hourlyMatrix: HourlyRow[];
  calls: CallLogRow[];
  activities: ActivityItem[];
  hasNext: boolean;
}

type RangePreset = "today" | "yesterday" | "7d" | "30d" | "custom";

function shiftIstDate(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return formatIstDateInput(d);
}

function CallReportsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const agentIdFilter = searchParams.get("agentId") ?? "";

  const [preset, setPreset] = useState<RangePreset>("today");
  const [from, setFrom] = useState(() => formatIstDateInput(new Date()));
  const [to, setTo] = useState(() => formatIstDateInput(new Date()));
  const [page, setPage] = useState(1);
  const [connectivity, setConnectivity] = useState(
    searchParams.get("connectivity") === "CONNECTED" ? "CONNECTED" : "",
  );
  const [positive, setPositive] = useState(searchParams.get("positive") === "1");
  const [sourceFilter, setSourceFilter] = useState<"" | "android" | "fallback">("");
  const [shortOnly, setShortOnly] = useState(false);
  const [tab, setTab] = useState<"calls" | "activity">("calls");

  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (next: RangePreset) => {
    setPreset(next);
    setPage(1);
    if (next === "today") {
      const t = shiftIstDate(0);
      setFrom(t);
      setTo(t);
    } else if (next === "yesterday") {
      const y = shiftIstDate(1);
      setFrom(y);
      setTo(y);
    } else if (next === "7d") {
      setFrom(shiftIstDate(6));
      setTo(shiftIstDate(0));
    } else if (next === "30d") {
      setFrom(shiftIstDate(29));
      setTo(shiftIstDate(0));
    }
  };

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from, to, page: String(page) });
      if (positive) params.set("positive", "1");
      if (connectivity) params.set("connectivity", connectivity);
      if (agentIdFilter) params.set("agentId", agentIdFilter);
      if (sourceFilter) params.set("source", sourceFilter);
      if (shortOnly) params.set("short", "1");
      const res = await apiFetch<ReportsResponse>(`/api/v1/reports/calls?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load call reports");
    } finally {
      setLoading(false);
    }
  }, [from, to, connectivity, agentIdFilter, positive, sourceFilter, shortOnly, page]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const formatTime = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

  const formatDateTime = (iso: string) =>
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  const renderSourceBadge = (c: CallLogRow) => {
    if (c.timingSource === "ANDROID_LOG") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          Android · No Ring
        </span>
      );
    }
    if (c.timingSource === "ANDROID_FALLBACK") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle className="h-3 w-3" />
          Fallback
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Manual
      </span>
    );
  };

  const activityIcon = (type: ActivityItem["type"]) => {
    switch (type) {
      case "call":
        return <PhoneCall className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />;
      case "visit":
        return <Building2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />;
      case "form":
        return <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
      case "payment":
        return <IndianRupee className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />;
      case "eod":
        return <ClipboardCheck className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />;
    }
  };

  const s = data?.summary;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Calls, Talk Time &amp; Activity History
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Android talk time excludes ringing duration automatically. Showing IST ({from === to ? from : `${from} → ${to}`}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data?.canExport && (
            <a
              href={`/api/v1/reports/export?type=calls&format=xlsx&from=${from}&to=${to}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export Excel
            </a>
          )}
          <button
            type="button"
            onClick={loadReports}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Date Range Pills + Caller Selector */}
      <div className="crm-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "today", label: "Today" },
              { key: "yesterday", label: "Yesterday" },
              { key: "7d", label: "7 Days" },
              { key: "30d", label: "30 Days" },
              { key: "custom", label: "Custom" },
            ] as { key: RangePreset; label: string }[]
          ).map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => applyPreset(p.key)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === p.key
                  ? "bg-blue-600 text-white"
                  : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300"
              }`}
            >
              {p.label}
            </button>
          ))}
          {preset === "custom" && (
            <div className="flex items-center gap-1.5 pl-1">
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => {
                  setPage(1);
                  setFrom(e.target.value);
                }}
                aria-label="Start date"
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={to}
                min={from}
                onChange={(e) => {
                  setPage(1);
                  setTo(e.target.value);
                }}
                aria-label="End date"
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data?.isManager && data.hourlyMatrix.length > 0 && (
            <select
              aria-label="Filter calls by caller"
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 pr-8 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
              value={agentIdFilter}
              onChange={(e) => {
                setPage(1);
                router.replace(e.target.value ? `/calls?agentId=${e.target.value}` : "/calls", {
                  scroll: false,
                });
              }}
            >
              <option value="">All callers</option>
              {data.hourlyMatrix.map((a) => (
                <option key={a.agentId} value={a.agentId}>
                  {a.agentName}{a.role !== "TELECALLER" ? ` (${ROLE_LABELS[a.role]})` : ""}
                </option>
              ))}
            </select>
          )}
          <select
            value={connectivity}
            onChange={(e) => {
              setPage(1);
              setConnectivity(e.target.value);
            }}
            aria-label="Filter by call connectivity"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 pr-8 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All outcomes</option>
            {CONNECTIVITY_DISPOSITIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadReports} />}

      {loading && !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : data && s ? (
        <>
          {/* 4 Big KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="crm-card border-l-4 border-l-blue-600 p-4">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Calls Made
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {s.totalCalls}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {s.connectedCalls} connected ({s.connectRatePct}%) · {s.autoLogPct}% Android verified
              </div>
            </div>
            <div className="crm-card border-l-4 border-l-emerald-600 p-4">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                True Talk Time (No Ring)
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatDurationCompact(s.talkSeconds)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Avg {formatDurationCompact(s.avgTalkSeconds)} / connected call
              </div>
            </div>
            <div className="crm-card border-l-4 border-l-amber-500 p-4">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Ringing / Idle &amp; Quality
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {formatDurationCompact(s.ringingSeconds)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Excluded from talk · {s.shortCallsCount} short (&lt;10s) · {s.fallbackCount} fallback
              </div>
            </div>
            <div className="crm-card border-l-4 border-l-indigo-600 p-4">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Activities &amp; Outputs
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {s.interestedCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Interested · {s.visitsCount} visits · {s.formsCount} forms · {s.paymentsCount} fees
              </div>
            </div>
          </div>

          {/* Caller Audit Comparison — Mobile Cards + Properly Aligned Desktop Table */}
          {data.isManager && data.hourlyMatrix.length > 0 && (
            <div className="crm-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Caller Time Spent &amp; Call Integrity Audit
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tap a caller name to filter logs
                </span>
              </div>

              {/* Mobile Summary Cards (no horizontal squeeze) */}
              <div className="divide-y divide-[var(--border-default)] md:hidden">
                {data.hourlyMatrix.map((r) => (
                  <article key={r.agentId} className="space-y-2 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setPage(1);
                            router.replace(
                              agentIdFilter === r.agentId ? "/calls" : `/calls?agentId=${r.agentId}`,
                              { scroll: false },
                            );
                          }}
                          className="font-bold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {r.agentName}
                        </button>
                        {r.role !== "TELECALLER" && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {ROLE_LABELS[r.role]}
                          </span>
                        )}
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.totalCalls === 0
                            ? "bg-slate-100 text-slate-500 dark:bg-slate-800"
                            : r.autoLogPct >= 80
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        Auto {r.autoLogPct}%
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 rounded-lg bg-[var(--bg-subtle)] p-2 text-center text-[11px]">
                      <div>
                        <div className="font-bold tabular-nums">{r.totalCalls}</div>
                        <div className="text-[10px] text-slate-500">Calls</div>
                      </div>
                      <div>
                        <div className="font-bold tabular-nums">{r.connectedCalls}</div>
                        <div className="text-[10px] text-slate-500">Conn</div>
                      </div>
                      <div>
                        <div className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatDurationCompact(r.talkSeconds)}</div>
                        <div className="text-[10px] text-slate-500">Talk</div>
                      </div>
                      <div>
                        <div className="font-bold tabular-nums text-slate-500">{formatDurationCompact(r.ringingSeconds)}</div>
                        <div className="text-[10px] text-slate-500">Ring</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                      <span>Avg: <strong>{formatDurationCompact(r.avgTalkSeconds)}</strong></span>
                      <span>Short: <strong className={r.shortCallsCount >= 5 ? "text-rose-600" : ""}>{r.shortCallsCount}</strong></span>
                      <span>Fallback: <strong className={r.fallbackCount > 0 ? "text-amber-600" : ""}>{r.fallbackCount}</strong></span>
                      {data.isSingleDay && r.maxIdleGapMinutes > 0 && (
                        <span>Idle: <strong className={r.maxIdleGapMinutes >= 25 ? "text-rose-600" : ""}>{r.maxIdleGapMinutes}m</strong></span>
                      )}
                      <span>Break: <strong>{r.breakMinutes}m</strong></span>
                    </div>
                  </article>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase whitespace-nowrap">
                    <tr>
                      <th className="px-4 py-2.5">Caller</th>
                      <th className="px-3 py-2.5 text-right">Calls</th>
                      <th className="px-3 py-2.5 text-right">Conn</th>
                      <th className="px-3 py-2.5 text-right">Talk</th>
                      <th className="px-3 py-2.5 text-right">Ring</th>
                      <th className="px-3 py-2.5 text-right">Avg</th>
                      <th className="px-3 py-2.5 text-right">Auto %</th>
                      <th className="px-3 py-2.5 text-right">&lt;10s</th>
                      <th className="px-3 py-2.5 text-right">Fallback</th>
                      <th className="px-3 py-2.5 text-right">Idle</th>
                      <th className="px-4 py-2.5 text-right">Break</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)] whitespace-nowrap">
                    {data.hourlyMatrix.map((r) => (
                      <tr key={r.agentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPage(1);
                                router.replace(
                                  agentIdFilter === r.agentId ? "/calls" : `/calls?agentId=${r.agentId}`,
                                  { scroll: false },
                                );
                              }}
                              className="text-left font-semibold text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {r.agentName}
                            </button>
                            {r.role !== "TELECALLER" && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {ROLE_LABELS[r.role]}
                              </span>
                            )}
                          </div>
                          {r.firstCallAt && (
                            <div className="text-[10px] text-slate-500">
                              {formatTime(r.firstCallAt)}–{formatTime(r.lastCallAt)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                          {r.totalCalls}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {r.connectedCalls}
                          {r.totalCalls > 0 && (
                            <span className="ml-1 text-[10px] text-slate-500">
                              ({Math.round((r.connectedCalls / r.totalCalls) * 100)}%)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatDurationCompact(r.talkSeconds)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">
                          {formatDurationCompact(r.ringingSeconds)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatDurationCompact(r.avgTalkSeconds)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.totalCalls === 0
                                ? "bg-slate-100 text-slate-500 dark:bg-slate-800"
                                : r.autoLogPct >= 80
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            }`}
                          >
                            {r.autoLogPct}%
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span className={r.shortCallsCount >= 5 ? "font-bold text-rose-600" : ""}>
                            {r.shortCallsCount}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span className={r.fallbackCount > 0 ? "font-semibold text-amber-600" : ""}>
                            {r.fallbackCount}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {data.isSingleDay && r.maxIdleGapMinutes > 0 ? (
                            <span className={r.maxIdleGapMinutes >= 25 ? "font-semibold text-rose-600" : ""}>
                              {r.maxIdleGapMinutes}m
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                          {r.breakMinutes}m
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Hour-by-Hour Grid (Single Day Only) */}
          {data.isSingleDay && (
            <div className="crm-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Hour-by-Hour Activity Grid ({data.from})
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Connected / Total
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Caller</th>
                      <th className="px-3 py-2.5">1st → Last</th>
                      <th className="px-3 py-2.5">Talk</th>
                      {data.hours.map((h) => (
                        <th key={h} className="px-1.5 py-2.5 text-center tabular-nums">
                          {h > 12 ? `${h - 12}p` : h === 12 ? "12p" : `${h}a`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {data.hourlyMatrix
                      .filter((r) => !agentIdFilter || r.agentId === agentIdFilter)
                      .map((row) => (
                        <tr key={row.agentId}>
                          <td className="px-4 py-2 font-semibold whitespace-nowrap text-slate-900 dark:text-slate-100">
                            {row.agentName}
                          </td>
                          <td className="px-3 py-2 text-[11px] tabular-nums whitespace-nowrap text-slate-500">
                            {formatTime(row.firstCallAt)} → {formatTime(row.lastCallAt)}
                          </td>
                          <td className="px-3 py-2 tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                            {formatDurationCompact(row.talkSeconds)}
                          </td>
                          {data.hours.map((h) => {
                            const cell = row.hourly[h] ?? { total: 0, connected: 0 };
                            const bg =
                              cell.total === 0
                                ? "bg-slate-50 text-slate-400 dark:bg-slate-900/60"
                                : cell.connected > 0
                                  ? "bg-emerald-50 font-semibold text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  : "bg-amber-50 font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-300";
                            return (
                              <td key={h} className="px-1 py-1.5 text-center">
                                <span
                                  className={`inline-block min-w-[32px] rounded px-1 py-0.5 text-[10px] tabular-nums ${bg}`}
                                >
                                  {cell.total === 0 ? "·" : `${cell.connected}/${cell.total}`}
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab Switch + Red-Flag Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
              <button
                type="button"
                onClick={() => setTab("calls")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  tab === "calls" ? "bg-blue-600 text-white" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <PhoneCall className="h-3.5 w-3.5" />
                Call Logs ({s.totalCalls})
              </button>
              <button
                type="button"
                onClick={() => setTab("activity")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                  tab === "activity" ? "bg-blue-600 text-white" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Activity Timeline ({data.activities.length})
              </button>
            </div>

            {tab === "calls" && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setPositive(false);
                    setSourceFilter("");
                    setShortOnly(false);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    !positive && !sourceFilter && !shortOnly
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                      : "border border-[var(--border-default)] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setPositive((v) => !v);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    positive
                      ? "bg-violet-600 text-white"
                      : "border border-[var(--border-default)] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Interested
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setSourceFilter((v) => (v === "android" ? "" : "android"));
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    sourceFilter === "android"
                      ? "bg-emerald-600 text-white"
                      : "border border-[var(--border-default)] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Android Log
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setSourceFilter((v) => (v === "fallback" ? "" : "fallback"));
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    sourceFilter === "fallback"
                      ? "bg-amber-600 text-white"
                      : "border border-[var(--border-default)] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Fallback / Manual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setShortOnly((v) => !v);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    shortOnly
                      ? "bg-rose-600 text-white"
                      : "border border-[var(--border-default)] text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Short (&lt;10s)
                </button>
              </div>
            )}
          </div>

          {tab === "calls" ? (
            <div className="crm-card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
                <PhoneCall className="h-4 w-4 text-slate-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Detailed Call Log · Page {page}
                </h2>
                <button
                  type="button"
                  className="ml-auto text-xs font-semibold disabled:opacity-40"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="text-xs font-semibold disabled:opacity-40"
                  disabled={!data.hasNext}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>

              {data.calls.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No calls match this filter"
                    description="Try expanding the date range or clearing red-flag filters."
                  />
                </div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="divide-y divide-[var(--border-default)] sm:hidden">
                    {data.calls.map((c) => (
                      <article key={c.id} className="space-y-1.5 p-4 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            className="font-bold text-blue-600 dark:text-blue-400"
                            href={`/leads/${c.leadId}`}
                          >
                            {c.studentName}
                          </Link>
                          {renderSourceBadge(c)}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {c.dialedPhoneDisplay} · {c.agentName} · {formatDateTime(c.startedAt)} IST
                        </p>
                        <div className="flex flex-wrap items-center gap-2 font-semibold">
                          <Badge tone={c.connectivityDisposition === "CONNECTED" ? "success" : "warning"}>
                            {formatEnumLabel(c.connectivityDisposition ?? c.callStatus)}
                          </Badge>
                          {c.interestDisposition && (
                            <span className="text-slate-700 dark:text-slate-300">
                              {formatEnumLabel(c.interestDisposition)}
                            </span>
                          )}
                          {c.shortCall && <Badge tone="danger">Short &lt;10s</Badge>}
                        </div>
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          Talk: {formatDurationCompact(c.connectedDurationSeconds)}
                          {c.ringingSeconds > 0 ? ` · Ring (excl.): ${formatDurationCompact(c.ringingSeconds)}` : ""}
                          {c.endedAt ? ` · Ended ${formatTime(c.endedAt)}` : ""}
                        </p>
                        {c.fallbackReason && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300">
                            Fallback: {c.fallbackReason}
                          </p>
                        )}
                        {c.agentNotes && <p className="break-words text-slate-600 dark:text-slate-300">{c.agentNotes}</p>}
                      </article>
                    ))}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto sm:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                        <tr>
                          <th className="px-4 py-3">Time &amp; Source</th>
                          <th className="px-3 py-3">Student</th>
                          <th className="px-3 py-3">Caller</th>
                          <th className="px-3 py-3">Outcome</th>
                          <th className="px-3 py-3">Talk (No Ring)</th>
                          <th className="px-3 py-3">Ring</th>
                          <th className="px-4 py-3">Notes / Fallback</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {data.calls.map((c) => (
                          <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {formatDateTime(c.startedAt)}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {renderSourceBadge(c)}
                                {c.shortCall && <Badge tone="danger">Short</Badge>}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                {c.endedAt ? `End ${formatTime(c.endedAt)} · ` : ""}Saved {formatTime(c.submittedAt)}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <Link
                                href={`/leads/${c.leadId}`}
                                className="font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                              >
                                {c.studentName}
                              </Link>
                              <div className="mono-code text-[11px] text-slate-500">
                                {c.dialedPhoneDisplay} ({c.dialedNumberType})
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="font-medium text-slate-800 dark:text-slate-200">{c.agentName}</div>
                              {c.agentRole !== "TELECALLER" && (
                                <div className="text-[10px] text-slate-500">{ROLE_LABELS[c.agentRole]}</div>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <Badge tone={c.connectivityDisposition === "CONNECTED" ? "success" : "warning"}>
                                {formatEnumLabel(c.connectivityDisposition ?? c.callStatus)}
                              </Badge>
                              <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                                {formatEnumLabel(c.interestDisposition)}
                              </div>
                            </td>
                            <td className="px-3 py-3 tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                              {c.connectedDurationSeconds > 0
                                ? formatDurationCompact(c.connectedDurationSeconds)
                                : "—"}
                            </td>
                            <td className="px-3 py-3 tabular-nums text-slate-500">
                              {c.ringingSeconds > 0 ? formatDurationCompact(c.ringingSeconds) : "—"}
                            </td>
                            <td className="max-w-xs px-4 py-3 text-slate-600 dark:text-slate-300">
                              {c.fallbackReason && (
                                <div className="mb-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                  Fallback: {c.fallbackReason}
                                </div>
                              )}
                              <div className="truncate">{c.agentNotes ?? "—"}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* Unified Chronological Activity Timeline */
            <div className="crm-card overflow-hidden">
              <div className="border-b border-[var(--border-default)] px-5 py-3.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Chronological Work Activity (Calls · Visits · Forms · Receipts · EOD)
                </h2>
              </div>
              {data.activities.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title="No activity in this date range"
                    description="Calls, visits booked, admission forms, ₹2,500 receipts, and EODs appear here automatically."
                  />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-default)]">
                  {data.activities.map((a) => (
                    <div key={a.id} className="flex items-start gap-3 px-5 py-3 text-xs">
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)]">
                        {activityIcon(a.type)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {a.leadId ? (
                            <Link
                              href={`/leads/${a.leadId}`}
                              className="font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400"
                            >
                              {a.title}
                            </Link>
                          ) : (
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {a.title}
                            </span>
                          )}
                          <span className="text-[11px] tabular-nums text-slate-500">
                            {formatDateTime(a.timestamp)} IST
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                          <strong>{a.actorName}</strong> · {a.subtitle}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

export default function CallReportsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={6} />}>
      <CallReportsContent />
    </Suspense>
  );
}
