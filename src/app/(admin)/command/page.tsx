"use client";
import {Revenue} from "@/components/Revenue";
import { StudentPipeline } from "@/components/StudentPipeline";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap, CheckCircle2, ArrowUpRight, Phone, PhoneIncoming, Heart, CalendarClock, ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  Flame,
  GitBranch,
  IndianRupee,
  RefreshCw,
  ListChecks,
  Users,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel, OBJECTION_TAG_OPTIONS, PAYMENT_STATUS_META } from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface CommandData {
  reportDate: string;
  hours: { hour: number; attempts: number; connected: number }[];
  summary: {
    interestedToday: number;
    admissionsToday: number;
    teamsCount: number;
    callersCount: number;
    totalLeads: number;
    unassignedLeads: number;
    urgentHotLeads: number;
    callsToday: number;
    connectedToday: number;
    visitsBookedTotal: number;
    visitAttendedTotal: number;
    visitNoShowTotal: number;
    showUpRatePct: number;
    approvedFeesInr: number;
    approvedFeesCount: number;
    awaitingAdminApprovalCount: number;
    awaitingTlPreCheckCount: number;
    overdueHotCallbacks: number;
    frequentReschedules: number;
    tlEodSubmittedCount: number;
  };
  hierarchy: {
    teamId: string;
    teamName: string;
    teamLead: { id: string; name: string; email: string } | null;
    callerCount: number;
    callsToday: number;
    connectedToday: number;
    connectRatePct: number;
    visitsBooked: number;
    eodSubmitted: boolean;
    callers: {
      id: string;
      name: string;
      role: string;
      admissionsToday: number;
      target: number;
      interested: number;
      availabilityStatus: string;
      callsToday: number;
      connectedToday: number;
      connectRatePct: number;
      visitsBooked: number;
    }[];
  }[];
  adminFeeQueue: {
    id: string;
    leadId: string;
    leadCode: string;
    studentName: string;
    courseCode: string | null;
    amountInr: number;
    utrReference: string | null;
    status: "PENDING_TL" | "TL_VERIFIED" | "ADMIN_APPROVED" | "REJECTED";
    uploadedByName: string;
    tlReviewedByName: string | null;
    hasReceiptFile: boolean;
    createdAt: string;
  }[];
  objections: { code: string; count: number }[];
  eodReports: {
    id: string;
    roleScope: string;
    status: "SUBMITTED" | "REVIEWED";
    callsMade: number;
    visitsBooked: number;
    feesUploadedInr: number;
    user: { name: string };
    team: { name: string } | null;
  }[];
}

const OBJECTION_LABEL_MAP = new Map(OBJECTION_TAG_OPTIONS.map((o) => [o.code, o.label]));

export default function AdminCommandPage() {
  const { showToast } = useUi();
  const [data, setData] = useState<CommandData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [teamId, setTeamId] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<CommandData>("/api/v1/command");
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load command centre");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer=setInterval(()=>{if(!document.hidden) void load()},30000);
    const refresh=()=>{if(!document.hidden) void load()};
    document.addEventListener("visibilitychange",refresh);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
  }, [load]);

  const handlePaymentAction = async (id: string, action: "TL_VERIFY" | "ADMIN_APPROVE" | "REJECT") => {
    setBusyId(id);
    try {
      await apiFetch(`/api/v1/payments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      showToast({
        title:
          action === "ADMIN_APPROVE"
            ? "Registration fee approved & admission confirmed"
            : action === "TL_VERIFY"
              ? "Marked verified"
              : "Receipt rejected",
        tone: action === "REJECT" ? "info" : "success",
      });
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Payment update failed",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSignOffEod = async (reportId: string) => {
    setBusyId(reportId);
    try {
      await apiFetch("/api/v1/eod-reports", {
        method: "PATCH",
        body: JSON.stringify({ reportId }),
      });
      showToast({ title: "EOD report signed off", tone: "success" });
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Could not sign off EOD",
        tone: "error",
      });
    } finally {
      setBusyId(null);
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
    return <ErrorNotice message={error ?? "Unable to load dashboard"} onRetry={load} />;
  }

  const s = data.summary;
  const maxObj = Math.max(1, ...(data.objections.map((o) => o.count) || [1]));

  const rate = s.callsToday ? Math.round(100 * s.connectedToday / s.callsToday) : null;
  const rows = data.hierarchy.filter(t => !teamId || t.teamId === teamId)
    .flatMap(t => t.callers.map(c => ({ ...c, team: t.teamName, key: t.teamId + c.id })))
    .sort((a,b) => b.callsToday - a.callsToday || a.name.localeCompare(b.name));
  const slots = data.hours.filter(h => h.attempts);
  const start = Math.min(8, slots[0]?.hour ?? 8);
  const end = Math.max(20, slots.at(-1)?.hour ?? 20);
  const peak = Math.max(1, ...slots.map(h => h.attempts));
  const count = (n:number) => n.toLocaleString("en-IN");
  const date = new Date(data.reportDate + "T12:00:00+05:30").toLocaleDateString("en-IN",
    { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const metrics = [
    {title:"Admissions today", value:count(s.admissionsToday), note:"Confirmed students", icon:GraduationCap, href:"/admissions?days=1",color:"bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"},
    {title:"Calls logged", value:count(s.callsToday), note:"Manual entries", icon:Phone, href:"/calls", color:"bg-blue-500/10 text-blue-600 dark:text-blue-400"},
    {title:"Connected", value:count(s.connectedToday), note:rate === null ? "No attempts yet" : rate + "% connection rate", icon:PhoneIncoming, href:"/calls?connectivity=CONNECTED",color:"bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"},
    {title:"Interested", value:count(s.interestedToday), note:"Positive outcomes", icon:Heart, href:"/calls?positive=1",color:"bg-violet-500/10 text-violet-600 dark:text-violet-400"},
    {title:"Overdue callbacks", value:count(s.overdueHotCallbacks), note:"Still awaiting a call", icon:CalendarClock, href:"/follow-ups?bucket=overdue",color:"bg-orange-500/10 text-orange-600 dark:text-orange-400"},
  ];
  const actions = [
    {label:"Unassigned leads", value:s.unassignedLeads, href:"/assignments", icon:GitBranch},
    {label:"Priority leads", value:s.urgentHotLeads, href:"/urgent", icon:Flame},
    {label:"Payment approvals", value:s.awaitingAdminApprovalCount, href:"/payments", icon:IndianRupee},
    {label:"Visits missed", value:s.visitNoShowTotal, href:"/visits?filter=no_show", icon:CalendarClock},
  ];
  return (
    <div className="mx-auto max-w-[1500px] space-y-5 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Admissions & calling</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{date} · IST · {s.callersCount} {s.callersCount === 1 ? "caller" : "callers"} across {s.teamsCount} {s.teamsCount === 1 ? "team" : "teams"}</p>
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <button onClick={load} disabled={loading} aria-label="Refresh dashboard" className="crm-card p-2.5"><RefreshCw className={loading ? "size-4 animate-spin" : "size-4"}/></button>
          <Link href="/imports" className="crm-card flex items-center gap-2 px-3 py-2"><FileSpreadsheet className="size-4"/>Import leads</Link>
          <Link href="/assignments" className="flex items-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-white hover:bg-blue-700"><GitBranch className="size-4"/>Assign leads</Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5">
        {metrics.map(({title,value,note,icon:Icon,href,color}) => (
          <Link key={title} href={href} className="crm-card relative p-4 transition-shadow hover:shadow-md first:col-span-2 first:border-emerald-500/50 first:bg-emerald-500/5 md:first:col-span-1">
            <span className={`mb-3 inline-flex rounded-xl p-2.5 md:float-right md:ml-1 ${color}`}><Icon className="size-5"/></span>
            <p className="text-xs font-medium text-[var(--text-secondary)]">{title}</p>
            <div className="my-1 text-3xl font-semibold tracking-tight">{value}</div>
            <p className="text-xs text-[var(--text-muted)]">{note}</p>
          </Link>
        ))}
      </div>
      <StudentPipeline refresh={data} />
      <Revenue refresh={data}/>
      <div className="grid gap-5 xl:grid-cols-3">
        <section className="crm-card min-w-0 p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Calls by reported hour</h2>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><span className="size-2 rounded-full bg-blue-300"/>Attempts<span className="ml-2 size-2 rounded-full bg-blue-700"/>Connected</div>
          </div>
          <div className="relative mt-6 flex h-40 gap-1">
            <div className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between" aria-hidden>{[0,1,2,3,4].map(n => <div key={n} className="border-t border-dashed border-[var(--border-default)]"/>)}</div>
            {data.hours.slice(start,end+1).map(h => (
              <div key={h.hour} className="group relative flex min-w-0 flex-1 flex-col items-center" tabIndex={0}
                aria-label={h.hour + ":00, " + h.attempts + " attempts, " + h.connected + " connected"}>
                <div className="relative flex h-full w-full max-w-8 items-end">
                  <div className="w-full rounded-t-md bg-blue-300" style={{height:100*h.attempts/peak+"%"}}/>
                  <div className="absolute bottom-0 w-full rounded-t-md bg-blue-700" style={{height:100*h.connected/peak+"%"}}/>
                </div>
                <span className="h-6 shrink-0 pt-2 text-[10px] text-[var(--text-secondary)]">{String(h.hour).padStart(2,"0")}</span>
                <span className="absolute top-0 z-10 hidden whitespace-nowrap rounded-md bg-slate-950 px-2 py-1 text-xs text-white group-hover:block group-focus:block">{h.connected} / {h.attempts}</span>
              </div>
            ))}
            {!s.callsToday && <p className="pointer-events-none absolute inset-x-0 top-12 text-center text-sm text-[var(--text-muted)]">No manual calls logged today</p>}
          </div>
        </section>
        <section className="crm-card px-5 py-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><ListChecks className="size-5 text-blue-500"/>Needs attention</h2>
          {actions.map(({label,value,href,icon:Icon}) => <Link key={label} href={href} className="flex items-center gap-3 border-b border-[var(--border-default)] py-3 text-sm last:border-none hover:text-blue-500">
            <Icon className="size-4 text-[var(--text-muted)]"/>{label}<strong className="ml-auto">{count(value)}</strong><ChevronRight className="size-4"/>
          </Link>)}
        </section>
      </div>
      <section className="crm-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Users className="size-5 text-blue-500"/>Caller performance today</h2>
          <select aria-label="Filter callers by team" value={teamId} onChange={e=>setTeamId(e.target.value)} className="max-w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
            <option value="">All teams</option>{data.hierarchy.map(t=><option key={t.teamId} value={t.teamId}>{t.teamName}</option>)}
          </select>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="sticky top-0 bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]"><tr>{["Caller","Calls / target","Connected","Rate","Interested","Admissions¹",""].map(h=><th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map(c=><tr key={c.key} className="border-t border-[var(--border-default)] hover:bg-[var(--bg-subtle)]">
              <td className="px-5 py-3"><div className="font-semibold">{c.name}</div><div className="text-xs text-[var(--text-muted)]">{c.team}</div></td>
              <td className="px-5"><Link className="text-blue-600 hover:underline dark:text-blue-400" href={`/calls?agentId=${c.id}`}>{c.callsToday} / {c.target || "—"}</Link><div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-[var(--bg-subtle)]"><div className="h-full rounded-full bg-blue-600" style={{width:(c.target ? Math.min(100,100*c.callsToday/c.target) : 0)+"%"}}/></div></td>
              <td className="px-5">{c.connectedToday}</td><td className="px-5">{c.callsToday ? c.connectRatePct+"%" : "—"}</td><td className="px-5">{c.interested}</td>
              <td className="px-5"><Link className="font-semibold text-emerald-600 hover:underline" href={`/admissions?days=1&owner=${c.id}`}>{c.admissionsToday}</Link></td>
              <td className="px-5"><Link className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400" href={`/urgent?agentId=${c.id}`}>Priority leads <ArrowUpRight className="size-3"/></Link></td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <p className="p-6 text-center text-sm">No active callers in this selection.</p>}
        </div>
        <p className="px-5 py-3 text-xs text-[var(--text-muted)]">¹ Admissions by current student owner. Calls by the person who logged them. Select a count for details.</p>
      </section>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          {/* Payment Verification Queue (₹2,500) */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <IndianRupee className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Payment review
                </h2>
              </div>
              <Link href="/payments" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                All Receipts
              </Link>
            </div>
            <div className="divide-y divide-[var(--border-default)]">
              {data.adminFeeQueue.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 dark:text-slate-400">
                  No receipts awaiting review.
                </div>
              ) : (
                data.adminFeeQueue.map((p) => {
                  const meta = PAYMENT_STATUS_META[p.status];
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/leads/${p.leadId}`}
                            className="font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100"
                          >
                            {p.studentName}
                          </Link>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          ₹{p.amountInr.toLocaleString("en-IN")} · UTR:{" "}
                          <span className="mono-code">{p.utrReference ?? "—"}</span> · By{" "}
                          {p.uploadedByName}
                          {p.tlReviewedByName ? ` · TL Checked: ${p.tlReviewedByName}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {p.hasReceiptFile && (
                          <a
                            href={`/api/v1/payments/${p.id}/receipt`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            Receipt
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={busyId === p.id || p.status!=="TL_VERIFIED"}
                          onClick={() => handlePaymentAction(p.id, "ADMIN_APPROVE")}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handlePaymentAction(p.id, "REJECT")}
                          className="rounded-lg border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Red Flags, Objections & TL EOD Sign-Offs */}
        <div className="space-y-5 lg:col-span-5">
                {/* Objection & Coaching Insights */}
          <div className="crm-card p-5">
            <div className="mb-3 flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Top Objections & Coaching Insights
              </h2>
            </div>
            {data.objections.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No concerns logged today.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {data.objections.map((obj) => (
                  <div key={obj.code} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {OBJECTION_LABEL_MAP.get(obj.code) ?? formatEnumLabel(obj.code)}
                      </span>
                      <span className="font-bold tabular-nums">{obj.count}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${Math.round((obj.count / maxObj) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TL EOD Sign-Off Tracker */}
          <div className="crm-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Today&apos;s EOD Submissions
                </h2>
              </div>
              <Link href="/eod" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
                View All
              </Link>
            </div>
            {data.eodReports.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No EOD reports submitted yet for {data.reportDate}.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {data.eodReports.slice(0, 6).map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {r.user.name}{" "}
                        <span className="text-[10px] font-normal text-slate-500">
                          ({r.roleScope === "TEAM_LEAD" ? "Team Lead" : "Caller"})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.callsMade} calls · {r.visitsBooked} visits · ₹{r.feesUploadedInr}
                      </div>
                    </div>
                    {r.status === "REVIEWED" ? (
                      <Badge tone="success">
                        <CheckCircle2 className="h-3 w-3" /> Signed Off
                      </Badge>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => handleSignOffEod(r.id)}
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-blue-600"
                      >
                        Sign Off
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>


    </div>
  );
}

