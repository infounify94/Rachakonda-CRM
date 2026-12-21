"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel } from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface VisitItem {
  id: string;
  leadId: string;
  leadCode: string;
  studentName: string;
  primaryPhoneDisplay: string;
  courseCode: string | null;
  city: string | null;
  teamName: string;
  bookedByName: string;
  assignedAgentName: string;
  scheduledAt: string;
  mode: string;
  centreName: string;
  status: "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";
  notes: string | null;
  isToday: boolean;
}

interface VisitsResponse {
  stats: {
    totalBooked: number;
    todayWalkIns: number;
    attended: number;
    noShow: number;
    pendingUpcoming: number;
    showUpRatePct: number;
  };
  items: VisitItem[];
}

function VisitsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useUi();
  const filter = searchParams.get("filter") ?? "all";

  const [data, setData] = useState<VisitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<VisitsResponse>(`/api/v1/visits?filter=${filter}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load institute visits");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const markStatus = async (visit: VisitItem, status: "ATTENDED" | "NO_SHOW") => {
    setBusyId(visit.id);
    try {
      await apiFetch(`/api/v1/leads/${visit.leadId}/counselling`, {
        method: "PATCH",
        body: JSON.stringify({ bookingId: visit.id, status }),
      });
      showToast({
        title: `${visit.studentName} marked ${formatEnumLabel(status)}`,
        tone: status === "ATTENDED" ? "success" : "info",
      });
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Failed to update visit",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Institute Visits — Booked vs. Actual
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Track promised campus visits, verify walk-in attendance, and follow up on no-shows.
          </p>
        </div>

        <button
          type="button"
          onClick={load}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="crm-card border-l-4 border-l-blue-600 p-4">
            <div className="text-[11px] text-slate-500">Total Booked</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data.stats.totalBooked}</div>
          </div>
          <div className="crm-card border-l-4 border-l-amber-500 p-4">
            <div className="text-[11px] text-slate-500">Today&apos;s Walk-Ins</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data.stats.todayWalkIns}</div>
          </div>
          <div className="crm-card border-l-4 border-l-emerald-600 p-4">
            <div className="text-[11px] text-slate-500">Turned Up (Attended)</div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {data.stats.attended}
            </div>
          </div>
          <div className="crm-card border-l-4 border-l-rose-600 p-4">
            <div className="text-[11px] text-slate-500">No-Show</div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
              {data.stats.noShow}
            </div>
          </div>
          <div className="crm-card border-l-4 border-l-indigo-600 p-4">
            <div className="text-[11px] text-slate-500">Show-Up Rate</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data.stats.showUpRatePct}%</div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { key: "all", label: "All Visits" },
          { key: "today", label: "Today" },
          { key: "upcoming", label: "Confirmed / Pending" },
          { key: "attended", label: "Attended" },
          { key: "no_show", label: "No-Show" },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => router.replace(t.key === "all" ? "/visits" : `/visits?filter=${t.key}`, { scroll: false })}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              filter === t.key
                ? "bg-[var(--brand-primary)] text-white"
                : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} onRetry={load} />}

      <div className="crm-card overflow-hidden">
        {loading || !data ? (
          <LoadingRows rows={5} />
        ) : data.items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No institute visits in this view"
              description="Book a campus visit from any student profile or the Live Dialer to track attendance here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="mobile-records visits-records w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3">Scheduled Date & Time</th>
                  <th className="px-3 py-3">Campus / Mode</th>
                  <th className="px-3 py-3">Booked By</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Mark Turn-Up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {data.items.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td data-label="Student" className="px-4 py-3">
                      <Link
                        href={`/leads/${v.leadId}`}
                        className="font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100"
                      >
                        {v.studentName}
                      </Link>
                      <div className="text-[11px] text-slate-500">
                        <span className="mono-code">{v.primaryPhoneDisplay}</span> · {v.courseCode ?? "Gen"}
                      </div>
                    </td>
                    <td data-label="Visit · IST" className="px-3 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {new Date(v.scheduledAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      {v.isToday && <Badge tone="warning">Today</Badge>}
                    </td>
                    <td data-label="Campus" className="px-3 py-3">
                      <div>{v.centreName}</div>
                      <div className="text-[10px] text-slate-500">{formatEnumLabel(v.mode)}</div>
                    </td>
                    <td data-label="Booked by" className="px-3 py-3">
                      <div>{v.bookedByName}</div>
                      <div className="text-[10px] text-slate-500">{v.teamName}</div>
                    </td>
                    <td data-label="Status" className="px-3 py-3">
                      <Badge
                        tone={
                          v.status === "ATTENDED"
                            ? "success"
                            : v.status === "NO_SHOW"
                              ? "danger"
                              : "info"
                        }
                      >
                        {formatEnumLabel(v.status)}
                      </Badge>
                    </td>
                    <td data-label="Attendance" className="px-4 py-3 text-right whitespace-nowrap">
                      {v.status === "BOOKED" ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => markStatus(v, "ATTENDED")}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Attended
                          </button>
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => markStatus(v, "NO_SHOW")}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-300"
                          >
                            <XCircle className="h-3 w-3" /> No-Show
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">Recorded</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function VisitsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={6} />}>
      <VisitsContent />
    </Suspense>
  );
}
