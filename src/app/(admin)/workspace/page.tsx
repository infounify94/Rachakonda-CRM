"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,ReceiptIndianRupee,ClipboardCheck,
  ArrowRight,
  CalendarClock,
  Coffee,
  Flame,
  MapPin,
  PhoneCall,
  PlusCircle,
  Radio,
  RefreshCw,
  Sparkles,
  WifiOff,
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

interface WorkspaceResponse {
  agent: {
    id: string;
    name: string;
    role: string;
    dailyCallTarget: number;
    availabilityStatus: "ONLINE" | "ON_BREAK" | "OFFLINE";
  };
  mobile:{ready:number;overdue:number;visits:number;receipts:number;enrolled:number;revenue:number;incentive:number};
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

export default function WorkspacePage() {
  const { showToast } = useUi();
  const [data, setData] = useState<WorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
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
      setDistricts(distRes.districts.filter((d) => d.unassigned > 0));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
    const timer = setInterval(()=>{if (!document.hidden) void loadWorkspace()},30000);
    return ()=>clearInterval(timer);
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
          title: `Assigned ${res.assignedCount} new students${res.district ? ` from ${res.district}` : ""} to your call queue!`,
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
  const m=data.mobile;
  const tiles=[
    {name:"Start Calling",icon:PhoneCall,href:"/dialer",badge:data.today.pendingUntouched+" untouched",tone:"bg-blue-100 text-blue-700"},
    {name:"Hot & Follow-Ups",icon:Flame,href:"/urgent",badge:m.overdue+" overdue",tone:"bg-orange-100 text-orange-700"},
    {name:"Admission Form",icon:GraduationCap,href:"/leads?pipeline=ready",badge:m.ready+" ready",tone:"bg-emerald-100 text-emerald-700"},
    {name:"Institute Visits",icon:MapPin,href:"/visits?filter=today",badge:m.visits+" today",tone:"bg-violet-100 text-violet-700"},
    {name:"₹2,500 Receipts",icon:ReceiptIndianRupee,href:"/payments",badge:m.receipts+" pending",tone:"bg-teal-100 text-teal-700"},
    {name:"My Day & EOD",icon:ClipboardCheck,href:"/eod",badge:data.today.callsCompletedToday+"/"+data.agent.dailyCallTarget+" calls",tone:"bg-indigo-100 text-indigo-700"},
  ];
  const completedRatio =
    data.agent.dailyCallTarget > 0
      ? Math.min(100, Math.round((data.today.callsCompletedToday / data.agent.dailyCallTarget) * 100))
      : 0;

  return (
    <div className="space-y-5 pb-10 lg:pb-0">
      {/* Header + Thumb-Friendly Status Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            My day
          </h1>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            {data.agent.name} · Call from your mobile and log each outcome.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleSetAvailability("ONLINE")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                status === "ONLINE"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              Online
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleSetAvailability("ON_BREAK")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                status === "ON_BREAK"
                  ? "bg-amber-500 text-slate-950 shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
              Break
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleSetAvailability("OFFLINE")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                status === "OFFLINE"
                  ? "bg-slate-800 text-white shadow-xs dark:bg-slate-700"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              Offline
            </button>
          </div>

          <button
            type="button"
            onClick={loadWorkspace}
            aria-label="Refresh workspace"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadWorkspace} />}

      <nav aria-label="Daily tasks" className="grid grid-cols-2 gap-2.5 md:hidden">
        {tiles.map(({name,icon:Icon,href,badge,tone})=><Link key={name} href={href} className="crm-card flex min-h-28 min-w-0 flex-col items-start gap-2 p-3 active:ring-2 active:ring-blue-500">
          <div className="flex w-full flex-wrap items-center justify-between gap-1"><span className={`rounded-lg p-2 ${tone}`}><Icon className="size-5"/></span>
          <span className="text-[11px] font-semibold tabular-nums">{badge}</span></div>
          <strong className="text-sm leading-tight">{name}</strong>
          {href==="/eod" && <span className="text-[11px] leading-4">₹{m.revenue.toLocaleString("en-IN")} revenue · ₹{m.incentive} est. incentive</span>}
          {href==="/payments" && <span className="text-xs">Upload fee proof</span>}
        </Link>)}
      </nav>
      <section className="hidden md:block rounded-2xl bg-blue-950 p-4 text-white sm:p-5">
        <h2 className="font-semibold">Your calling queue</h2>
        <p className="mt-1 text-sm text-blue-100">Check due callbacks first. Call from your mobile, return here and save the result, duration and next step. Calls are logged manually.</p>
        <p className="mt-3 text-sm font-semibold">{data.today.pendingUntouched ? `${data.today.pendingUntouched} students still need a first attempt` : data.leadQuota.hasPendingRequest ? "Batch requested · awaiting approval" : "Ready for your next batch"}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm font-semibold">
          {!data.today.pendingUntouched && !data.leadQuota.hasPendingRequest && <a href="#request-batch" className="rounded-lg bg-emerald-600 px-4 py-3">Get Next 10 or 20</a>}
          <Link className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 text-blue-950" href="/dialer"><PhoneCall className="size-4"/>Start calling</Link>
          <Link className="rounded-lg border border-blue-400 px-3 py-3" href="/follow-ups">Callbacks ({data.today.pendingFollowUps})</Link>
          <Link className="px-3 py-3 underline underline-offset-4" href="/calls">My call log</Link>
        </div>
      </section>

      {/* My Students by Status — Quick Jump Sections */}
      {data.pipelineCounts && (
        <section className="crm-card p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
              My Students by Status
            </h2>
            <Link href="/leads" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400">
              View All →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {[
              { label: "Untouched", value: data.pipelineCounts.remaining, href: "/leads?pipeline=remaining", tone: "text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300" },
              { label: "Contacted", value: data.pipelineCounts.contacted, href: "/leads?pipeline=contacted", tone: "text-slate-800 bg-slate-50 border-slate-200 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-200" },
              { label: "Interested", value: data.pipelineCounts.interested, href: "/leads?pipeline=interested", tone: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300" },
              { label: "Parent Call", value: data.pipelineCounts.parentDiscussion, href: "/leads?pipeline=parent_discussion", tone: "text-indigo-700 bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300" },
              { label: "Ready Form", value: data.pipelineCounts.ready, href: "/leads?pipeline=ready", tone: "text-blue-700 bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-800 dark:text-blue-300" },
              { label: "Not Conn.", value: data.pipelineCounts.notConnected, href: "/leads?pipeline=not_connected", tone: "text-orange-700 bg-orange-50 border-orange-200 dark:bg-orange-950/40 dark:border-orange-800 dark:text-orange-300" },
              { label: "Not Inter.", value: data.pipelineCounts.declined, href: "/leads?pipeline=declined", tone: "text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300" },
              { label: "Admitted", value: data.pipelineCounts.admitted, href: "/admissions", tone: "text-teal-700 bg-teal-50 border-teal-200 dark:bg-teal-950/40 dark:border-teal-800 dark:text-teal-300" },
            ].map((s) => (
              <Link
                key={s.label}
                href={s.href}
                className={`flex flex-col rounded-xl border px-3 py-2 transition hover:shadow-xs ${s.tone}`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{s.label}</span>
                <span className="mt-0.5 text-lg font-bold tabular-nums">{s.value}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Today's Scorecard Bento Grid */}
      <div className="hidden gap-3 md:grid md:grid-cols-3 lg:grid-cols-6">
        <Link href="/admissions?days=1"><MetricTile label="Admissions today" value={data.today.admissionsToday} tone="emerald" /></Link>
        <MetricTile
          label="Untouched"
          value={data.today.pendingUntouched}
          tone={data.today.pendingUntouched > 0 ? "amber" : "emerald"}
        />
        <Link href="/calls"><MetricTile label="Calls logged" value={data.today.callsCompletedToday} /></Link>
        <MetricTile label="Connected" value={data.today.connectedToday} tone="blue" />
        <MetricTile label="Interested" value={data.today.interestedToday} tone="emerald" />
        <MetricTile label="Callbacks due within 24h" value={data.today.pendingFollowUps} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left / Primary Focus Column */}
        <div className="space-y-5 lg:col-span-8">
          {data.nextLead ? (
            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-5 text-white shadow-lg sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/30 bg-blue-500/15 px-3 py-1 text-[11px] font-semibold text-blue-200">
                  <Flame className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  Next Student to Call
                </span>
                <span className="mono-code rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-slate-700">
                  Score {data.nextLead.leadScore}/100
                </span>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-white">
                    {data.nextLead.studentName}
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-blue-300">
                      {data.nextLead.courseCode ?? "General"}
                    </span>
                    <span>{data.nextLead.preferredLanguage}</span>
                    {data.nextLead.city && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-400" />
                        {data.nextLead.city}
                      </span>
                    )}
                    <span className="text-slate-400">
                      {pluralize(data.nextLead.totalCallAttempts, "prior call")}
                    </span>
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900 px-3.5 py-2 ring-1 ring-slate-800">
                  <div className="text-[10px] font-medium text-slate-400">Primary Number</div>
                  <div className="mono-code text-sm font-semibold text-white">
                    {data.nextLead.primaryPhoneDisplay}
                  </div>
                </div>
              </div>

              {/* Thumb-Friendly Mobile & Desktop Action Buttons */}
              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Link
                  href={`/leads/${data.nextLead.id}`}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  <PhoneCall className="h-4 w-4" />
                  Call & Log Outcome
                </Link>
                <Link
                  href="/dialer"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4 text-blue-400" />
                  Open call list
                </Link>
              </div>
            </div>
          ) : (
            <div className="crm-card p-6">
              <EmptyState
                title="No calls due right now"
                description="Review scheduled callbacks or request more leads."
                action={
                  <Link
                    href="/follow-ups"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <CalendarClock className="h-4 w-4" />
                    Check Callbacks
                  </Link>
                }
              />
            </div>
          )}

          {/* Request Fresh Batch */}
          <div id="request-batch" className="crm-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Request Fresh Batch
              </h2>
              <Badge tone={data.leadQuota.eligibleForMoreLeads ? "success" : "neutral"}>
                {data.leadQuota.eligibleForMoreLeads ? "Eligible" : "In Progress"}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {data.leadQuota.eligibilityReason}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <select
                value={selectedDistrict}
                onChange={(e) => handleDistrictChange(e.target.value)}
                disabled={busyAction || data.leadQuota.hasPendingRequest}
                aria-label="Choose district zone"
                className="h-11 min-w-[160px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">
                  Any District ({districts.reduce((s, d) => s + d.unassigned, 0).toLocaleString("en-IN")})
                </option>
                {districts.map((d) => (
                  <option key={d.district} value={d.district}>
                    {d.district} ({d.unassigned.toLocaleString("en-IN")})
                  </option>
                ))}
              </select>
              <select
                value={requestCount}
                onChange={(e) => setRequestCount(e.target.value)}
                disabled={busyAction || data.leadQuota.hasPendingRequest}
                aria-label="Number of leads to request"
                className="h-11 w-28 shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="10">10 leads</option>
                <option value="20">20 leads</option>
              </select>
              <button
                type="button"
                disabled={
                  busyAction ||
                  !data.leadQuota.eligibleForMoreLeads ||
                  data.leadQuota.hasPendingRequest
                }
                onClick={handleRequestLeads}
                className="inline-flex min-h-11 min-w-[180px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
              >
                <PlusCircle className="h-3.5 w-3.5 shrink-0" />
                {data.leadQuota.hasPendingRequest
                  ? "Pending Review"
                  : selectedDistrict
                    ? `Get ${requestCount} (${selectedDistrict})`
                    : `Get Next ${requestCount} Students`}
              </button>
            </div>

            {data.recentRequests.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[var(--border-default)] pt-3">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Recent Requests
                </div>
                {data.recentRequests.slice(0, 3).map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300"
                  >
                    <span>
                      {req.requestedCount} asked
                      {req.status === "APPROVED" ? ` · ${req.assignedCount} assigned` : ""}
                    </span>
                    <Badge
                      tone={
                        req.status === "APPROVED"
                          ? "success"
                          : req.status === "REJECTED"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {formatEnumLabel(req.status)}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-between text-sm font-semibold text-blue-600 md:hidden">
            <Link href="/calls">My call log</Link><Link href="/follow-ups">All callbacks</Link><Link href="/admissions?days=1">{m.enrolled} enrolled</Link>
          </div>
          {/* Mobile-Friendly Upcoming Queue Cards */}
          <div className="crm-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Your Priority Queue ({data.queue.length})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Sorted by lead score and freshness
                </p>
              </div>
              <Link
                href="/leads"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                All Leads <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {data.queue.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Queue is currently empty.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-default)]">
                {data.queue.slice(0, 8).map((lead) => (
                  <Link
                    key={lead.id}
                    href={`/leads/${lead.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:px-5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {lead.studentName}
                        </span>
                        <Badge tone="info">{lead.courseCode ?? "Gen"}</Badge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        <span className="mono-code">{lead.primaryPhoneDisplay}</span> ·{" "}
                        {lead.preferredLanguage}
                        {lead.city ? ` · ${lead.city}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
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
        </div>

        {/* Right / Quota & Callbacks Column */}
        <div className="space-y-5 lg:col-span-4">
          {/* Progress Bar Card */}
          <div className="crm-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Daily call target
              </h2>
              <span className="text-sm font-bold tabular-nums text-blue-600 dark:text-blue-400">
                {completedRatio}%
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-[width] duration-300"
                style={{ width: `${completedRatio}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {data.today.callsCompletedToday} of {data.agent.dailyCallTarget} calls logged today
            </p>
          </div>

          {/* Pending Callbacks Shortcut */}
          <Link
            href="/follow-ups"
            className="crm-card flex items-center justify-between gap-3 p-5 hover:border-blue-400 dark:hover:border-blue-700"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {pluralize(data.today.pendingFollowUps, "Pending Callback")}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Tap to review due & overdue follow-ups
                </div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400" />
          </Link>


        </div>
      </div>
    </div>
  );
}

function MetricTile({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string | number;
  tone?: "default" | "blue" | "emerald" | "amber";
}) {
  const valueClass = {
    default: "text-slate-900 dark:text-slate-100",
    blue: "text-blue-600 dark:text-blue-400",
    emerald: "text-emerald-600 dark:text-emerald-400",
    amber: "text-amber-600 dark:text-amber-400",
  }[tone];

  return (
    <div className="crm-card p-3.5 sm:p-4">
      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${valueClass}`}>{value}</div>
    </div>
  );
}
