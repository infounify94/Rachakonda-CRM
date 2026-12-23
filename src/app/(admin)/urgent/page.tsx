"use client";
import {AdmissionLink} from "@/components/AdmissionLink";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  Clock,
  Flame,
  MessageSquarePlus,
  PhoneCall,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { formatEnumLabel, OBJECTION_TAG_OPTIONS } from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface UrgentLeadItem {
  id: string;
  leadCode: string;
  studentName: string;
  guardianName: string | null;
  primaryPhoneDisplay: string;
  courseCode: string | null;
  city: string | null;
  schoolCollege: string | null;
  preferredLanguage: string;
  stage: string;
  leadScore: number;
  isUrgent: boolean;
  latestInterest: string | null;
  latestConnectivity: string | null;
  totalCallAttempts: number;
  nextFollowUpAt: string | null;
  dueStatus: "OVERDUE" | "DUE_SOON" | "TODAY" | "UPCOMING" | "HOT_NO_TIME";
  dueDeltaMinutes: number | null;
  assignedAgent: { id: string; name: string } | null;
  teamName: string;
  teamLeadName: string | null;
  calledBy: { id: string; name: string; callsToday: number } | null;
  lastNote: string | null;
  lastObjections: string[];
  nextVisit: { scheduledAt: string; centreName: string | null; mode: string } | null;
}

interface UrgentPayload {
  summary: {
    total: number;
    overdue: number;
    dueSoon: number;
    dueToday: number;
    interestedHot: number;
    visitsBooked: number;
  };
  items: UrgentLeadItem[];
}

const OBJECTION_LABEL = new Map(OBJECTION_TAG_OPTIONS.map((o) => [o.code, o.label]));

function formatDueCountdown(item: UrgentLeadItem): string {
  if (item.dueDeltaMinutes === null) return "Needs callback time";
  const abs = Math.abs(item.dueDeltaMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const span = h > 0 ? `${h}h ${m}m` : `${m}m`;
  if (item.dueDeltaMinutes < 0) return `OVERDUE ${span}`;
  if (item.dueDeltaMinutes === 0) return "Due right now";
  return `Due in ${span}`;
}

function UrgentLeadsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useUi();

  const bucket = searchParams.get("bucket") ?? "all";
  const agentIdFilter = searchParams.get("agentId") ?? "";

  const [data, setData] = useState<UrgentPayload | null>(null);
  const [actorRole, setActorRole] = useState("TELECALLER");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Inline TL Coaching Note modal
  const [coachTarget, setCoachTarget] = useState<UrgentLeadItem | null>(null);
  const [coachNote, setCoachNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ bucket });
      if (agentIdFilter) qs.set("agentId", agentIdFilter);
      const [res, me] = await Promise.all([
        apiFetch<UrgentPayload>(`/api/v1/urgent-leads?${qs.toString()}`),
        apiFetch<{ user: { role: string } }>("/api/v1/auth/me"),
      ]);
      setData(res);
      setActorRole(me.user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load urgent leads");
    } finally {
      setLoading(false);
    }
  }, [bucket, agentIdFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const canCoach = ["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(actorRole);

  const submitCoachingNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coachTarget || !coachNote.trim()) return;
    setSavingNote(true);
    try {
      await apiFetch("/api/v1/urgent-leads", {
        method: "POST",
        body: JSON.stringify({ leadId: coachTarget.id, note: coachNote.trim(), markUrgent: true }),
      });
      showToast({ title: `Coaching note saved for ${coachTarget.studentName}`, tone: "success" });
      setCoachTarget(null);
      setCoachNote("");
      await load();
    } catch (err) {
      showToast({ title: err instanceof ApiError ? err.message : "Failed to save note", tone: "error" });
    } finally {
      setSavingNote(false);
    }
  };

  const setBucket = (b: string) => {
    const qs = new URLSearchParams();
    if (b !== "all") qs.set("bucket", b);
    if (agentIdFilter) qs.set("agentId", agentIdFilter);
    const s = qs.toString();
    router.replace(s ? `/urgent?${s}` : "/urgent", { scroll: false });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Flame className="h-5 w-5 text-rose-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Urgent, Interested & Follow-Up Leads
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Shows exact follow-up due timeframe, who spoke with the student, employee call count today, and Team Lead guidance.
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

      {/* Urgency Bucket Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: "all", label: `All Hot (${data?.summary.total ?? 0})` },
          { key: "overdue", label: `Overdue (${data?.summary.overdue ?? 0})` },
          { key: "due_today", label: `Due Today (${(data?.summary.dueToday ?? 0) + (data?.summary.dueSoon ?? 0) + (data?.summary.overdue ?? 0)})` },
          { key: "interested", label: `Interested (${data?.summary.interestedHot ?? 0})` },
          { key: "visits", label: `Visits Booked (${data?.summary.visitsBooked ?? 0})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setBucket(tab.key)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              bucket === tab.key
                ? tab.key === "overdue"
                  ? "bg-rose-600 text-white"
                  : "bg-[var(--brand-primary)] text-white"
                : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-slate-700 hover:border-blue-400 dark:text-slate-300"
            }`}
          >
            {tab.label}
          </button>
        ))}

        {agentIdFilter && (
          <button
            type="button"
            onClick={() => router.replace("/urgent", { scroll: false })}
            className="rounded-full bg-blue-100 px-3 py-1.5 text-xs font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200"
          >
            Clear Caller Filter ×
          </button>
        )}
      </div>

      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading || !data ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : data.items.length === 0 ? (
        <div className="crm-card p-6">
          <EmptyState
            title="No urgent leads in this bucket"
            description="When a telecaller marks a student as Interested, Callback Requested, or Visit Booked, it appears here automatically for the caller, Team Lead, and Admin Manager."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {data.items.map((item) => {
            const borderClass =
              item.dueStatus === "OVERDUE"
                ? "border-l-rose-600"
                : item.dueStatus === "DUE_SOON"
                  ? "border-l-amber-500"
                  : "border-l-blue-600";

            return (
              <div
                key={item.id}
                className={`crm-card flex flex-col justify-between gap-3 border-l-4 p-4 ${borderClass}`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/leads/${item.id}`}
                          className="text-sm font-bold text-slate-900 hover:text-blue-600 dark:text-slate-100"
                        >
                          {item.studentName}
                        </Link>
                        {item.courseCode && <Badge tone="info">{item.courseCode}</Badge>}
                        <Badge
                          tone={
                            item.dueStatus === "OVERDUE"
                              ? "danger"
                              : item.dueStatus === "DUE_SOON"
                                ? "warning"
                                : "info"
                          }
                        >
                          <Clock className="h-3 w-3" />
                          {formatDueCountdown(item)}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="mono-code">{item.primaryPhoneDisplay}</span> ·{" "}
                        {item.preferredLanguage}
                        {item.city ? ` · ${item.city}` : ""}
                        {item.schoolCollege ? ` · ${item.schoolCollege}` : ""}
                      </p>
                    </div>

                    <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      Score {item.leadScore}
                    </span>
                  </div>

                  {/* Who Called & Team Lead Ownership Strip */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Caller: {item.calledBy?.name ?? item.assignedAgent?.name ?? "Unassigned"}
                      {item.calledBy ? ` (${item.calledBy.callsToday} calls today)` : ""}
                    </span>
                    <span>TL: {item.teamLeadName ?? "—"} ({item.teamName})</span>
                    <span>{item.totalCallAttempts} attempts on lead</span>
                  </div>

                  {/* Latest Outcome, Timeframe, Objections & Comment */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {item.latestInterest && (
                      <Badge tone="success">{formatEnumLabel(item.latestInterest)}</Badge>
                    )}
                    {item.nextFollowUpAt && (
                      <span className="text-slate-500">
                        Follow-up:{" "}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {new Date(item.nextFollowUpAt).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </strong>
                      </span>
                    )}
                    {item.nextVisit && (
                      <Badge tone="info">
                        <Building2 className="h-3 w-3" /> Visit{" "}
                        {new Date(item.nextVisit.scheduledAt).toLocaleDateString("en-IN")}
                      </Badge>
                    )}
                  </div>

                  {item.lastObjections.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.lastObjections.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                        >
                          {OBJECTION_LABEL.get(tag) ?? formatEnumLabel(tag)}
                        </span>
                      ))}
                    </div>
                  )}

                  {item.lastNote && (
                    <p className="rounded-lg border border-[var(--border-default)] p-2.5 text-xs whitespace-pre-line text-slate-600 dark:text-slate-300">
                      {item.lastNote}
                    </p>
                  )}
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] pt-2.5">
                  {canCoach && (
                    <button
                      type="button"
                      onClick={() => setCoachTarget(item)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      Guide Caller
                    </button>
                  )}
                  <AdmissionLink lead={item}/>
                  <Link
                    href={`/leads/${item.id}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Call & Update
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TL / Admin Coaching Note Modal */}
      {coachTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <form
            onSubmit={submitCoachingNote}
            className="max-h-[86dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Guide Caller — {coachTarget.studentName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Appears pinned inside the lead&apos;s notes for {coachTarget.assignedAgent?.name ?? "the caller"}.
            </p>
            <textarea
              required
              rows={3}
              value={coachNote}
              onChange={(e) => setCoachNote(e.target.value)}
              placeholder="e.g. Explain ₹2,500 refundable study-material policy and offer Saturday 11 AM demo visit."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs dark:border-slate-700"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCoachTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingNote}
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white"
              >
                {savingNote ? "Saving…" : "Send Guidance"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function UrgentLeadsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={6} />}>
      <UrgentLeadsContent />
    </Suspense>
  );
}
