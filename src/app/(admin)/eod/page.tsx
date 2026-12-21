"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, RefreshCw, Send } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface EodResponse {
  reportDate: string;
  myTodaySubmitted: boolean;
  liveToday: {
    reportDate: string;
    callsMade: number;
    connectedCalls: number;
    interestedCount: number;
    visitsBooked: number;
    visitsAttended: number;
    feesUploadedInr: number;
  };
  reports: {
    id: string;
    reportDate: string;
    roleScope: string;
    callsMade: number;
    connectedCalls: number;
    interestedCount: number;
    visitsBooked: number;
    visitsAttended: number;
    feesUploadedInr: number;
    summaryNotes: string | null;
    status: "SUBMITTED" | "REVIEWED";
    user: { id: string; name: string; role: string };
    team: { name: string } | null;
    reviewedBy: { name: string } | null;
  }[];
}

export default function EodReportsPage() {
  const { showToast } = useUi();
  const [data, setData] = useState<EodResponse | null>(null);
  const [actorRole, setActorRole] = useState("TELECALLER");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, me] = await Promise.all([
        apiFetch<EodResponse>("/api/v1/eod-reports"),
        apiFetch<{ user: { role: string } }>("/api/v1/auth/me"),
      ]);
      setData(res);
      setActorRole(me.user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load EOD reports");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitMyEod = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/eod-reports", {
        method: "POST",
        body: JSON.stringify({ summaryNotes: notes.trim() || null }),
      });
      showToast({
        title:
          actorRole === "SUPERVISOR"
            ? "Team EOD submitted to Admin Manager"
            : "Your daily EOD submitted to Team Lead",
        tone: "success",
      });
      setNotes("");
      await load();
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Failed to submit EOD", tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const signOffReport = async (reportId: string) => {
    try {
      await apiFetch("/api/v1/eod-reports", {
        method: "PATCH",
        body: JSON.stringify({ reportId }),
      });
      showToast({ title: "EOD report reviewed & signed off", tone: "success" });
      await load();
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Sign-off failed", tone: "error" });
    }
  };

  const canSignOff = ["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(actorRole);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-emerald-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              End-of-Day (EOD) Work Submission & Sign-Off
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Telecallers submit daily work to Team Lead → Team Lead submits Team EOD to Admin Manager.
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

      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading || !data ? (
        <div className="crm-card">
          <LoadingRows rows={5} />
        </div>
      ) : (
        <>
          {/* Live Today Submission Card */}
          <form onSubmit={submitMyEod} className="crm-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                My Live Stats for Today ({data.reportDate})
              </h2>
              {data.myTodaySubmitted ? (
                <Badge tone="success">
                  <CheckCircle2 className="h-3 w-3" /> Submitted Today
                </Badge>
              ) : (
                <Badge tone="warning">Pending Submission</Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <MiniStat label="Calls Made" value={data.liveToday.callsMade} />
              <MiniStat label="Connected" value={data.liveToday.connectedCalls} />
              <MiniStat label="Interested" value={data.liveToday.interestedCount} />
              <MiniStat label="Visits Booked" value={data.liveToday.visitsBooked} />
              <MiniStat
                label="Fees Uploaded"
                value={`₹${data.liveToday.feesUploadedInr.toLocaleString("en-IN")}`}
              />
            </div>

            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Summarize hot parents, common doubts (e.g. ₹2,500 fee), or tomorrow's plan…"
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting
                  ? "Submitting…"
                  : data.myTodaySubmitted
                    ? "Update Today's EOD"
                    : actorRole === "SUPERVISOR"
                      ? "Submit Team EOD to Admin"
                      : "Submit My EOD to Team Lead"}
              </button>
            </div>
          </form>

          {/* Submitted Reports History */}
          <div className="crm-card overflow-hidden">
            <div className="border-b border-[var(--border-default)] px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Submitted EOD Reports ({data.reports.length})
              </h2>
            </div>

            {data.reports.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No EOD reports submitted yet"
                  description="Use the one-click button above at the end of your shift to submit verified daily numbers."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="mobile-records eod-records w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                    <tr>
                      <th className="px-4 py-3">Date & Person</th>
                      <th className="px-3 py-3 text-right">Calls (Conn.)</th>
                      <th className="px-3 py-3 text-right">Interested</th>
                      <th className="px-3 py-3 text-right">Visits</th>
                      <th className="px-3 py-3 text-right">Fees ₹</th>
                      <th className="px-3 py-3">Notes</th>
                      <th className="px-4 py-3 text-right">Sign-Off</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {data.reports.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td data-label="Day & staff" className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {r.user.name}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {r.reportDate} · {r.roleScope === "TEAM_LEAD" ? "Team Lead" : "Telecaller"}
                            {r.team ? ` · ${r.team.name}` : ""}
                          </div>
                        </td>
                        <td data-label="Calls" className="px-3 py-3 text-right tabular-nums">
                          {r.callsMade} ({r.connectedCalls})
                        </td>
                        <td data-label="Interested" className="px-3 py-3 text-right tabular-nums">{r.interestedCount}</td>
                        <td data-label="Visits" className="px-3 py-3 text-right tabular-nums">{r.visitsBooked}</td>
                        <td data-label="Fees" className="px-3 py-3 text-right font-semibold tabular-nums">
                          ₹{r.feesUploadedInr.toLocaleString("en-IN")}
                        </td>
                        <td data-label="Notes" className="max-w-xs truncate px-3 py-3 text-slate-600 dark:text-slate-300">
                          {r.summaryNotes ?? "—"}
                        </td>
                        <td data-label="Sign-off" className="px-4 py-3 text-right">
                          {r.status === "REVIEWED" ? (
                            <Badge tone="success">Reviewed</Badge>
                          ) : canSignOff && r.user.role !== actorRole ? (
                            <button
                              type="button"
                              onClick={() => signOffReport(r.id)}
                              className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-blue-600"
                            >
                              Sign Off
                            </button>
                          ) : (
                            <Badge tone="warning">Submitted</Badge>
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

function MiniStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
    </div>
  );
}
