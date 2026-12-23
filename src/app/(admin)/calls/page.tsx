"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, PhoneCall, RefreshCw, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { CONNECTIVITY_DISPOSITIONS, formatEnumLabel } from "@/lib/crm-constants";
import { formatIstDateInput } from "@/lib/date-ist";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface HourlyRow {
  agentId: string;
  agentName: string;
  availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  firstCallAt: string | null;
  lastCallAt: string | null;
  totalCalls: number;
  connectedCalls: number;
  interestedCount: number;
  talkSeconds: number;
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
  whoSpoke: string;
  callStatus: string;
  connectivityDisposition: string | null;
  interestDisposition: string | null;
  connectedDurationSeconds: number;
  agentNotes: string | null;
  isSandbox: boolean;
  startedAt: string;
  androidTiming: boolean;
  endedAt: string | null;
  submittedAt: string;
}

interface ReportsResponse {
  date: string;
  hours: number[];
  hourlyMatrix: HourlyRow[];
  calls: CallLogRow[];
  hasNext: boolean;
}

function CallReportsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const agentIdFilter = searchParams.get("agentId") ?? "";

  const [page,setPage] = useState(1);
  const [date, setDate] = useState(() => formatIstDateInput(new Date()));
  const [connectivity, setConnectivity] = useState(searchParams.get("connectivity") === "CONNECTED" ? "CONNECTED" : "");
  const [positive, setPositive] = useState(searchParams.get("positive") === "1");
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ date, page:String(page) });
      if (positive) params.set("positive", "1");
      if (connectivity) params.set("connectivity", connectivity);
      if (agentIdFilter) params.set("agentId", agentIdFilter);
      const res = await apiFetch<ReportsResponse>(`/api/v1/reports/calls?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load call reports");
    } finally {
      setLoading(false);
    }
  }, [date, connectivity, agentIdFilter, positive, page]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const timingLabel = (c:{androidTiming:boolean; endedAt:string|null}) =>
    c.androidTiming ? "Android log · " + (c.endedAt ? "Ended "+formatTime(c.endedAt) : "End unavailable") : "Manual";
  const formatTime = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "—";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Call Reports & Hour-by-Hour Activity
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Call time and duration are self-reported. Saved time comes from the CRM (IST).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {positive && <button onClick={() => {setPage(1);setPositive(false)}} className="rounded-full bg-violet-100 px-3 py-2 text-xs font-semibold text-violet-800">Interested ×</button>}
          {!!data && (data.hourlyMatrix.length > 1 || agentIdFilter) && (
            <select aria-label="Filter calls by caller" className="h-10 max-w-full rounded-lg border px-3 text-xs" value={agentIdFilter}
              onChange={e=>{setPage(1);router.replace(e.target.value ? "/calls?agentId="+e.target.value : "/calls",{scroll:false})}}>
              <option value="">All callers</option>
              {data.hourlyMatrix.map(a=><option key={a.agentId} value={a.agentId}>{a.agentName}</option>)}
            </select>
          )}
          <input
            type="date"
            value={date}
            onChange={(e) => {setPage(1);setDate(e.target.value)}}
            aria-label="Filter report date"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            value={connectivity}
            onChange={(e) => {setPage(1);setConnectivity(e.target.value)}}
            aria-label="Filter by call connectivity"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Outcomes</option>
            {CONNECTIVITY_DISPOSITIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={loadReports}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadReports} />}

      {loading && !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : data ? (
        <>
          {/* Hour-by-Hour Activity Matrix */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-blue-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Hour-by-Hour Agent Calling Grid ({data.date})
                </h2>
              </div>
              <span className="text-xs text-slate-500">Cell format: Connected / Total attempts</span>
            </div>

            {data.hourlyMatrix.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No active agents found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Agent</th>
                      <th className="px-3 py-3">1st Call</th>
                      <th className="px-3 py-3">Last Call</th>
                      <th className="px-3 py-3">Talk</th>
                      <th className="px-3 py-3">Interested</th>
                      {data.hours.map((h) => (
                        <th key={h} className="px-2 py-3 text-center tabular-nums">
                          {h > 12 ? `${h - 12}p` : h === 12 ? "12p" : `${h}a`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.hourlyMatrix.map((row) => (
                      <tr key={row.agentId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                          {row.agentName}
                        </td>
                        <td className="px-3 py-3 tabular-nums text-slate-600">
                          {formatTime(row.firstCallAt)}
                        </td>
                        <td className="px-3 py-3 tabular-nums text-slate-600">
                          {formatTime(row.lastCallAt)}
                        </td>
                        <td className="px-3 py-3 tabular-nums font-medium text-slate-800">
                          {row.talkSeconds ? Math.round(row.talkSeconds / 60) + "m" : "—"}
                        </td>
                        <td className="px-3 py-3 tabular-nums font-semibold text-emerald-700">
                          {row.interestedCount}
                        </td>
                        {data.hours.map((h) => {
                          const cell = row.hourly[h] ?? { total: 0, connected: 0 };
                          const bg =
                            cell.total === 0
                              ? "bg-slate-50 text-slate-400"
                              : cell.connected > 0
                                ? "bg-emerald-50 text-emerald-900 font-semibold"
                                : "bg-amber-50 text-amber-900 font-medium";
                          return (
                            <td key={h} className="px-1.5 py-2 text-center">
                              <span
                                className={`inline-block min-w-[36px] rounded px-1.5 py-1 text-[11px] tabular-nums ${bg}`}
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
            )}
          </div>

          {/* Detailed Call Logs */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-5 py-4">
              <PhoneCall className="h-4 w-4 text-slate-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Call log · Page {page}
              </h2>
              <button className="ml-auto text-xs font-medium disabled:opacity-40" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
              <button className="text-xs font-medium disabled:opacity-40" disabled={!data.hasNext} onClick={()=>setPage(page+1)}>Next</button>
            </div>

            {data.calls.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No calls recorded on this date"
                  description="Check your filters. Calls appear here after the caller saves a result."
                />
              </div>
            ) : (
              <>
              <div className="divide-y divide-slate-200 sm:hidden">
                {data.calls.map(c=><article key={c.id} className="space-y-2 p-4 text-xs">
                  <Link className="block text-sm font-semibold text-blue-600" href={`/leads/${c.leadId}`}>{c.studentName} · {c.dialedPhoneDisplay}</Link>
                  <p>{c.agentName} · {formatTime(c.startedAt)} · {c.connectedDurationSeconds ? Math.floor(c.connectedDurationSeconds/60)+"m "+c.connectedDurationSeconds%60+"s" : "No duration"}</p>
                  <p className="font-medium">{formatEnumLabel(c.connectivityDisposition ?? c.callStatus)} · {formatEnumLabel(c.interestDisposition)}</p>
                  {c.agentNotes && <p className="break-words">{c.agentNotes}</p>}
                  <p className="text-xs font-medium">{timingLabel(c)}</p>
                  <p className="text-slate-500">Saved {formatIstDateInput(new Date(c.submittedAt))} · {formatTime(c.submittedAt)} IST</p>
                </article>)}
              </div>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Call / saved</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Agent</th>
                      <th className="px-4 py-3">Connectivity</th>
                      <th className="px-4 py-3">Interest & Who Spoke</th>
                      <th className="px-4 py-3">Duration</th>
                      <th className="px-4 py-3">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.calls.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-600">
                          {formatTime(c.startedAt)}
                          <div className="text-xs font-medium">{timingLabel(c)}</div>
                          <div className="text-xs text-[var(--text-muted)]">Saved {formatIstDateInput(new Date(c.submittedAt)) !== date ? formatIstDateInput(new Date(c.submittedAt)) : ""} {formatTime(c.submittedAt)}</div>
                          {c.isSandbox && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-800">
                              SBX
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/leads/${c.leadId}`}
                            className="font-semibold text-slate-900 hover:text-blue-700"
                          >
                            {c.studentName}
                          </Link>
                          <div className="mono-code text-[11px] text-slate-500">
                            {c.dialedPhoneDisplay} ({c.dialedNumberType})
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{c.agentName}</td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              c.connectivityDisposition === "CONNECTED" ? "success" : "warning"
                            }
                          >
                            {formatEnumLabel(c.connectivityDisposition ?? c.callStatus)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <div>{formatEnumLabel(c.interestDisposition)}</div>
                          <div className="text-[11px] text-slate-500">
                            Spoke: {formatEnumLabel(c.whoSpoke)}
                          </div>
                        </td>
                        <td className="px-4 py-3 tabular-nums font-medium text-slate-800">
                          {c.connectedDurationSeconds ? Math.floor(c.connectedDurationSeconds/60) + "m " + (c.connectedDurationSeconds%60) + "s" : "—"}
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 text-slate-600">
                          {c.agentNotes ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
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
