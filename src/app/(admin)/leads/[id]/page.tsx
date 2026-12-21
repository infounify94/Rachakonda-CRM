"use client";
import {Effort,CreditEditor,type Trail} from "@/components/Effort";
import {AdmissionLink} from "@/components/AdmissionLink";

import { useManualTiming } from "@/components/ui/ManualTiming";
import { MobileCall } from "@/components/ui/MobileCall";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type {
  ConnectivityDisposition,
  InterestDisposition,
  LeadStage,
  WhoSpoke,
} from "@prisma/client";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Copy,
  Mail,
  MessageSquare,
  NotebookPen,
  PhoneCall,
  PhoneOff,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  CONNECTIVITY_DISPOSITIONS,
  formatEnumLabel,
  INTEREST_DISPOSITIONS,
  LEAD_STAGE_META,
  OBJECTION_TAG_OPTIONS,
  WHO_SPOKE_OPTIONS,
} from "@/lib/crm-constants";
import { formatIstDateTimeLocal } from "@/lib/date-ist";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface LeadDetail extends Trail {
  canConfirm:boolean;
  id: string;
  leadCode: string;
  studentName: string;
  guardianName: string | null;
  contactPersonType: string;
  primaryPhoneDisplay: string;
  guardianPhoneDisplay: string;
  guardianPhoneE164: string | null;
  alternatePhoneDisplay: string;
  email: string | null;
  examYear: number | null;
  academicCycle: string | null;
  learningMode: string;
  city: string | null;
  district?: string | null;
  mandal?: string | null;
  villageTown?: string | null;
  schoolCollege?: string | null;
  preferredCollege?: string | null;
  educationLevel?: string | null;
  coachingType?: string;
  entranceExamScore?: string | null;
  entranceExamRank?: number | null;
  eligibilityStatus?: string;
  committedFeeInr?: number | null;
  batchPreference?: string | null;
  admissionFormSubmittedAt?: string | null;
  applicationNo?: string | null;
  preferredLanguage: string;
  preferredCentre: string | null;
  campaignName: string | null;
  stage: LeadStage;
  latestConnectivity: string | null;
  latestInterest: string | null;
  totalCallAttempts: number;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  isDnc: boolean;
  dncReason: string | null;
  allowCall: boolean;
  allowWhatsapp: boolean;
  allowEmail: boolean;
  consentNotes: string | null;
  leadScore: number;
  scoreBreakdown: string[];
  notes: string | null;
  customFields?: Record<string, unknown> | null;
  course: { code: string; name: string } | null;
  source: { name: string } | null;
  assignedAgent: { id: string; name: string; email: string } | null;
  assignedTeam: { id: string; name: string } | null;
  counsellingBookings?: {
    id: string;
    scheduledAt: string;
    mode: string;
    centreName: string | null;
    status: "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";
  }[];
  admissions?: {
    id: string;
    studentIdCode?: string | null;
    coachingType?: string;
    batchName: string | null;
    telecallingInfluenced: boolean;
    enrolledAt: string;
  }[];
}

interface TimelineItem {
  id: string;
  type: "call" | "follow_up" | "assignment" | "counselling" | "audit";
  timestamp: string;
  title: string;
  subtitle: string;
  actorName: string;
}

type TimelineTab = "all" | "calls" | "followups" | "counselling" | "notes" | "messages";

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useUi();

  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const timing = useManualTiming();
  const attemptKey = React.useRef<string | null>(null);
  const [dialTarget, setDialTarget] = useState<"PRIMARY" | "GUARDIAN">("PRIMARY");

  // Disposition form
  const [connectivity, setConnectivity] = useState<ConnectivityDisposition | "">("");
  const [interest, setInterest] = useState<InterestDisposition | "">("");
  const [whoSpoke, setWhoSpoke] = useState<WhoSpoke>("STUDENT");
  const [objectionTags, setObjectionTags] = useState<string[]>([]);
  const [callNotes, setCallNotes] = useState("");
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpDueAt, setFollowUpDueAt] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return formatIstDateTimeLocal(d);
  });
  const [followUpReason, setFollowUpReason] = useState("Counselling / course callback");

  // Profile notes + tabs
  const [timelineTab, setTimelineTab] = useState<TimelineTab>("all");
  const [noteDraft, setNoteDraft] = useState("");
  const [editingNotes, setEditingNotes] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ tone: "success" | "error"; text: string; showFormLink?: boolean } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const loadLead = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ lead: LeadDetail; timeline: TimelineItem[] }>(
        `/api/v1/leads/${id}`,
      );
      setLead(res.lead);
      setTimeline(res.timeline);
      setNoteDraft(res.lead.notes ?? "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load student profile");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadLead();
  }, [loadLead]);



  const handleSaveDisposition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;
    setSubmitting(true);
    setActionMsg(null);
    try {
      const isConn = connectivity === "CONNECTED";
      if (!connectivity || (isConn && !interest)) throw new Error("Select a result");
      attemptKey.current ??= crypto.randomUUID();
      await apiFetch(`/api/v1/leads/${lead.id}/calls`, {
        method: "POST",
        headers: { "Idempotency-Key": attemptKey.current },
        body: JSON.stringify({ mode: "manual", dialedNumberType: dialTarget, outcome: {
          ...timing.payload(isConn),
          connectivityDisposition: connectivity,
          interestDisposition: isConn ? interest : null,
          whoSpoke: isConn ? whoSpoke : "UNKNOWN",
          objectionTags: isConn ? objectionTags : [],
          agentNotes: callNotes || null,
          followUpDueAt:
            scheduleFollowUp && followUpDueAt
              ? new Date(`${followUpDueAt}:00+05:30`).toISOString()
              : null,
          followUpReason: scheduleFollowUp ? followUpReason : null,
        }}),
      });
      const savedReady =
        isConn && ["INTERESTED", "HIGHLY_INTERESTED", "WANTS_COUNSELLING"].includes(interest);
      attemptKey.current = null;
      timing.reset();
    setConnectivity("");
      setInterest("");
      setWhoSpoke("STUDENT");
      setDialTarget("PRIMARY");
      setScheduleFollowUp(false);
      setObjectionTags([]);
      setCallNotes("");
      setActionMsg({
        tone: "success",
        text: savedReady
          ? "Call saved under Interested / Ready for Form. You can fill the admission form now or anytime later."
          : "Call disposition and timeline saved.",
        showFormLink: savedReady,
      });
      showToast({ title: "Call disposition saved", tone: "success" });
      await loadLead();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to save disposition";
      setActionMsg({ tone: "error", text: msg });
      showToast({ title: msg, tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDnc = async () => {
    if (!lead) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/leads/${lead.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          isDnc: !lead.isDnc,
          dncReason: !lead.isDnc ? "Marked Do Not Contact from Student Profile" : null,
        }),
      });
      showToast({
        title: !lead.isDnc ? "Marked Do Not Contact" : "Cleared DNC suppression",
        tone: "info",
      });
      await loadLead();
    } catch (err) {
      setActionMsg({
        tone: "error",
        text: err instanceof ApiError ? err.message : "Failed to update DNC status",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/leads/${lead.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notes: noteDraft.trim() || null }),
      });
      setEditingNotes(false);
      showToast({ title: "Student notes updated", tone: "success" });
      await loadLead();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Failed to save notes",
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyFollowUpMessage = async () => {
    if (!lead) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const msg = `Hello ${lead.studentName}! Thank you for speaking with Rachakonda Admissions regarding ${lead.course?.name ?? "our coaching programmes"}. Complete your counselling preferences here: ${origin}/enquiry`;
    await navigator.clipboard.writeText(msg);
    setCopiedMsg(true);
    showToast({ title: "Copied approved enquiry link to clipboard", tone: "success" });
    setTimeout(() => setCopiedMsg(false), 2500);
  };

  const [visitTime, setVisitTime] = useState("");
  const [batch, setBatch] = useState("");
  useEffect(() => {
    if (lead && window.location.hash === "#admission") document.getElementById("admission")?.scrollIntoView();
  }, [lead?.id]);

  const handleBookCounselling = async () => {
    if (!lead) return;
    setSubmitting(true);
    setActionMsg(null);
    try {
      const visit = new Date(visitTime + "+05:30");
      if (!visitTime || !(visit.getTime() > Date.now())) {
        showToast({title:"Choose a future counselling time",tone:"error"});
        return;
      }
      await apiFetch(`/api/v1/leads/${lead.id}/counselling`, {
        method: "POST",
        body: JSON.stringify({
          scheduledAt: visit.toISOString(),
          mode: lead.learningMode === "ONLINE" ? "ONLINE" : "OFFLINE",
          centreName: lead.preferredCentre ?? lead.city ?? "Main Campus",
        }),
      });
      setActionMsg({ tone: "success", text: "Counselling session booked and stage updated." });
      showToast({ title: "Counselling session booked", tone: "success" });
      await loadLead();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not book counselling";
      setActionMsg({ tone: "error", text: msg });
      showToast({ title: msg, tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkCounsellingStatus = async (
    bookingId: string,
    status: "ATTENDED" | "NO_SHOW",
  ) => {
    if (!lead) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/leads/${lead.id}/counselling`, {
        method: "PATCH",
        body: JSON.stringify({ bookingId, status }),
      });
      setActionMsg({ tone: "success", text: `Counselling marked ${status}.` });
      showToast({ title: `Counselling marked ${status}`, tone: "success" });
      await loadLead();
    } catch (err) {
      setActionMsg({
        tone: "error",
        text: err instanceof ApiError ? err.message : "Could not update counselling",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordAdmission = async () => {
    if (!lead || !window.confirm("Confirm admission for " + lead.studentName + "? This closes pending callbacks.")) return;
    setSubmitting(true);
    setActionMsg(null);
    try {
      const res = await apiFetch<{ admission: { telecallingInfluenced: boolean } }>(
        `/api/v1/leads/${lead.id}/admission`,
        {
          method: "POST",
          body: JSON.stringify({
            batchName: batch.trim() || lead.batchPreference || lead.academicCycle || null,
          }),
        },
      );
      const text = `Admission confirmed (${res.admission.telecallingInfluenced ? "Telecalling-influenced" : "Direct"}).`;
      setActionMsg({ tone: "success", text });
      showToast({ title: text, tone: "success" });
      await loadLead();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not record admission";
      setActionMsg({ tone: "error", text: msg });
      showToast({ title: msg, tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredTimeline = useMemo(() => {
    if (timelineTab === "all") return timeline;
    if (timelineTab === "calls") return timeline.filter((t) => t.type === "call");
    if (timelineTab === "followups") return timeline.filter((t) => t.type === "follow_up");
    if (timelineTab === "counselling") return timeline.filter((t) => t.type === "counselling");
    return timeline.filter((t) => t.type === "audit" || t.type === "assignment");
  }, [timeline, timelineTab]);

  if (loading) {
    return (
      <div className="crm-card">
        <LoadingRows rows={8} />
      </div>
    );
  }

  if (error || !lead) {
    return <ErrorNotice message={error ?? "Lead not found"} onRetry={loadLead} />;
  }

  const stageMeta = LEAD_STAGE_META[lead.stage];
  const isConnectedSelected = connectivity === "CONNECTED";


  return (
    <div className="space-y-5">
      {/* Top Breadcrumb + Student Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/leads"
            className="mb-1.5 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Leads
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{lead.studentName}</h1>
            <span className="mono-code rounded bg-slate-200/80 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {lead.leadCode}
            </span>
            <Badge tone={stageMeta.tone}>{stageMeta.label}</Badge>
            {lead.isDnc && <Badge tone="danger">DO NOT CONTACT</Badge>}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {lead.course ? `${lead.course.code} — ${lead.course.name}` : "Course unmapped"} ·{" "}
            {lead.preferredLanguage} · Contact Role: {formatEnumLabel(lead.contactPersonType)} · Owner:{" "}
            {lead.assignedAgent?.name ?? "Unassigned"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dialer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Open call list
          </Link>
          <button
            type="button"
            onClick={handleToggleDnc}
            disabled={submitting}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
              lead.isDnc
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                : "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
            }`}
          >
            <PhoneOff className="h-3.5 w-3.5" />
            {lead.isDnc ? "Clear DNC Suppression" : "Mark Do Not Contact"}
          </button>
        </div>
      </div>

      {actionMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            actionMsg.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
          }`}
        >
          {actionMsg.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          <span>{actionMsg.text}</span>
          {actionMsg.showFormLink && (
            <Link
              href={`/admissions/new?leadId=${lead.id}`}
              className="ml-auto shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Open Admission Form →
            </Link>
          )}
        </div>
      )}

      {/* 3-Column Layout: LEFT (Identity & Academic) · CENTER (Dialer + Timeline) · RIGHT (Status, Consent, Lifecycle) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN (3 cols) */}
        <div className="space-y-5 lg:col-span-3">
          <div className="crm-card p-4">
            <h2 className="mb-3 text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Student & Parent Contacts
            </h2>
            <dl className="space-y-2.5 text-xs">
              <DetailRow label="Student" value={lead.studentName} />
              <DetailRow label="Primary" value={lead.primaryPhoneDisplay} mono />
              <DetailRow label="Guardian" value={lead.guardianName ?? "—"} />
              <DetailRow label="Guardian Ph." value={lead.guardianPhoneDisplay} mono />
              <DetailRow label="Alt Phone" value={lead.alternatePhoneDisplay} mono />
              <DetailRow label="Email" value={lead.email ?? "—"} />
            </dl>
          </div>

          <div className="crm-card p-4">
            <h2 className="mb-3 text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Course, Exam & Location
            </h2>
            <dl className="space-y-2.5 text-xs">
              <DetailRow label="Target Course" value={lead.course?.code ?? "Unmapped"} />
              <DetailRow label="Coaching Type" value={formatEnumLabel(lead.coachingType ?? "FREE")} />
              <DetailRow label="Application No" value={lead.applicationNo ?? "—"} mono />
              {lead.admissionFormSubmittedAt && <>
                <DetailRow label="Form submitted" value={new Date(lead.admissionFormSubmittedAt).toLocaleDateString("en-IN")} />
                <DetailRow label="Batch preference" value={lead.batchPreference ?? "—"} />
                <DetailRow label="Committed fee" value={lead.committedFeeInr == null ? "—" : "₹" + lead.committedFeeInr.toLocaleString("en-IN")} />
              </>}
              <DetailRow label="Student ID" value={lead.admissions?.[0]?.studentIdCode ?? "—"} mono />
              <DetailRow
                label="Exam Year"
                value={lead.examYear ? `${lead.examYear} ${lead.academicCycle ?? ""}`.trim() : "—"}
              />
              <DetailRow label="Qualification" value={lead.educationLevel ?? "—"} />
              <DetailRow label="School / College" value={lead.schoolCollege ?? "—"} />
              <DetailRow label="Pref. College" value={lead.preferredCollege ?? "—"} />
              <DetailRow label="Exam Score / Rank" value={lead.entranceExamRank ? `Rank ${lead.entranceExamRank}${lead.entranceExamScore ? ` (${lead.entranceExamScore})` : ""}` : lead.entranceExamScore ?? "—"} />
              <DetailRow label="Free Eligibility" value={formatEnumLabel(lead.eligibilityStatus ?? "PENDING")} />
              <DetailRow label="Learning Mode" value={formatEnumLabel(lead.learningMode)} />
              <DetailRow label="Language" value={lead.preferredLanguage} />
              <DetailRow label="District / City" value={lead.district ?? lead.city ?? "—"} />
              <DetailRow label="Mandal" value={lead.mandal ?? "—"} />
              <DetailRow label="Village / Town" value={lead.villageTown ?? "—"} />
              <DetailRow label="Pref. Centre" value={lead.preferredCentre ?? "—"} />
              <DetailRow label="Source" value={lead.source?.name ?? "Direct"} />
              <DetailRow label="Campaign" value={lead.campaignName ?? "—"} />
            </dl>
          </div>

          <div className="crm-card p-4">
            <div className="mb-3 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Owner & Team
              </h2>
            </div>
            <dl className="space-y-2 text-xs">
              <DetailRow label="Assigned Agent" value={lead.assignedAgent?.name ?? "Unassigned"} />
              <DetailRow label="Agent Email" value={lead.assignedAgent?.email ?? "—"} />
              <DetailRow label="Team" value={lead.assignedTeam?.name ?? "Default"} />
              <DetailRow label="Call Attempts" value={String(lead.totalCallAttempts)} />
            </dl>
          </div>
        </div>

        {/* CENTER COLUMN (5 cols) */}
        <div className="space-y-5 lg:col-span-5">
          <section className="crm-card p-5"><h2 className="mb-2 font-semibold">Caller contributions</h2>
            <Effort item={lead}/>
            {lead.canConfirm && lead.admissionId && <CreditEditor id={lead.admissionId} done={loadLead}/>}
          </section>
              {/* Manual mobile calling */}
          <div className="crm-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <PhoneCall className="size-4 text-emerald-600"/>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Log a mobile call
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Dial from your mobile and save the outcome here.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={dialTarget}
                  onChange={(e) => setDialTarget(e.target.value as "PRIMARY" | "GUARDIAN")}
                  disabled={submitting} aria-label="Phone number"
                  className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PRIMARY">Student ({lead.primaryPhoneDisplay})</option>
                  {lead.guardianPhoneE164 && (
                    <option value="GUARDIAN">Parent ({lead.guardianPhoneDisplay})</option>
                  )}
                </select>

                <MobileCall number={dialTarget === "PRIMARY" ? lead.primaryPhoneDisplay : lead.guardianPhoneDisplay} blocked={lead.isDnc || !lead.allowCall} />
              </div>
            </div>

            <form onSubmit={handleSaveDisposition} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  1. Call Connectivity Outcome
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CONNECTIVITY_DISPOSITIONS.filter(d => d.value !== "PROVIDER_FAILURE").map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => setConnectivity(d.value)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                        connectivity === d.value
                          ? d.isConnected
                            ? "border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-200"
                            : "border-amber-600 bg-amber-50 text-amber-900 ring-1 ring-amber-600 dark:bg-amber-950/60 dark:text-amber-200"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {timing.fields(isConnectedSelected)}
              {isConnectedSelected && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      2. Who Spoke?
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {WHO_SPOKE_OPTIONS.filter((w) => w.value !== "UNKNOWN").map((w) => (
                        <button
                          key={w.value}
                          type="button"
                          onClick={() => setWhoSpoke(w.value)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                            whoSpoke === w.value
                              ? "border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600 dark:bg-blue-950/60 dark:text-blue-200"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                          }`}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      3. Student / Parent Interest
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {INTEREST_DISPOSITIONS.map((i) => (
                        <button
                          key={i.value}
                          type="button"
                          onClick={() => { setInterest(i.value); if (i.value === "CALLBACK_REQUESTED") setScheduleFollowUp(true); }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                            interest === i.value
                              ? i.triggersDnc
                                ? "border-rose-600 bg-rose-50 text-rose-900 ring-1 ring-rose-600 dark:bg-rose-950/60 dark:text-rose-200"
                                : "border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600 dark:bg-blue-950/60 dark:text-blue-200"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                          }`}
                        >
                          {i.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      4. Common Objections (Optional)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {OBJECTION_TAG_OPTIONS.map((tag) => {
                        const selected = objectionTags.includes(tag.code);
                        return (
                          <button
                            key={tag.code}
                            type="button"
                            onClick={() =>
                              setObjectionTags((prev) =>
                                prev.includes(tag.code)
                                  ? prev.filter((t) => t !== tag.code)
                                  : [...prev, tag.code],
                              )
                            }
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              selected
                                ? "border-amber-600 bg-amber-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                            }`}
                          >
                            {tag.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 dark:border-slate-800">
                <div>
                  <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={scheduleFollowUp}
                      onChange={(e) => setScheduleFollowUp(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Schedule Next Follow-Up
                  </label>
                  {scheduleFollowUp && (
                    <div className="space-y-1.5">
                      <input
                        type="datetime-local"
                        value={followUpDueAt}
                        onChange={(e) => setFollowUpDueAt(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        value={followUpReason}
                        onChange={(e) => setFollowUpReason(e.target.value)}
                        placeholder="Reason (e.g. Parent discussion)"
                        className="h-8 w-full rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Conversation Notes
                  </label>
                  <textarea
                    rows={3}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Key objections, preferred batch, counselling timing..."
                    className="w-full rounded-lg border border-slate-300 p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || lead.isDnc || !lead.allowCall || !connectivity || (isConnectedSelected && (!interest || (interest === "CALLBACK_REQUESTED" && (!scheduleFollowUp || !followUpDueAt))))}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {submitting ? "Saving..." : "Save call result"}
                </button>
              </div>
            </form>
          </div>

          {/* Tabbed Activity Timeline */}
          <div className="crm-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Activity Timeline
              </h2>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "calls", label: "Calls" },
                    { key: "followups", label: "Follow-ups" },
                    { key: "counselling", label: "Counselling & Audit" },
                    { key: "notes", label: "Notes" },
                    { key: "messages", label: "Messages" },
                  ] as { key: TimelineTab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTimelineTab(t.key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      timelineTab === t.key
                        ? "bg-slate-900 text-white dark:bg-blue-600"
                        : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {timelineTab === "notes" ? (
              <div className="space-y-3">
                {editingNotes ? (
                  <form onSubmit={handleSaveNotes} className="space-y-2">
                    <textarea
                      rows={4}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      placeholder="Student background, marks, coaching preferences..."
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNotes(false);
                          setNoteDraft(lead.notes ?? "");
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Save Notes
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Student Profile Notes
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingNotes(true)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <NotebookPen className="h-3 w-3" /> Edit
                      </button>
                    </div>
                    <p className="whitespace-pre-line text-xs text-slate-600 dark:text-slate-300">
                      {lead.notes || "No profile notes saved yet."}
                    </p>
                  </div>
                )}
                {lead.customFields && Object.keys(lead.customFields).length > 0 && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
                    <div className="mb-2 text-xs font-semibold text-blue-900 dark:text-blue-200">
                      Additional Imported Details
                    </div>
                    <dl className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
                      {Object.entries(lead.customFields)
                        .filter(([k]) => k !== "deletionFlag")
                        .map(([k, v]) => (
                          <div key={k} className="rounded bg-white/80 px-2.5 py-1.5 border border-blue-100 dark:bg-slate-900 dark:border-slate-800">
                            <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{k}</dt>
                            <dd className="font-medium text-slate-900 dark:text-slate-100 break-words">{String(v ?? "—")}</dd>
                          </div>
                        ))}
                    </dl>
                    {Boolean(lead.customFields.deletionFlag) && (
                      <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-800">
                        <strong>Flagged for Deletion:</strong>{" "}
                        {String((lead.customFields.deletionFlag as Record<string, unknown>)?.reason ?? "No reason")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : timelineTab === "messages" ? (
              <div className="space-y-3 rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                  <Mail className="h-4 w-4 text-blue-600" />
                  WhatsApp & Email Threading (Phase 5 Deferred)
                </div>
                <p>
                  Official Meta WhatsApp Business Cloud API and Gmail/Transactional Email message logs will appear here once configured in Integration Settings.
                </p>
              </div>
            ) : filteredTimeline.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No activity matching this tab yet.</p>
            ) : (
              <div className="space-y-3">
                {filteredTimeline.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(item.timestamp).toLocaleString("en-IN")} · {item.actorName}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.subtitle}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (4 cols) */}
        <div className="space-y-5 lg:col-span-4">
          {/* Priority Score & Current Status */}
          <div className="crm-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Lead Priority Score</h2>
              <span className="text-xl font-bold tabular-nums text-[var(--brand-primary)]">
                {lead.leadScore}/100
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, lead.leadScore))}%` }}
              />
            </div>
            <ul className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-400">
              {lead.scoreBreakdown.map((reason) => (
                <li key={reason}>• {reason}</li>
              ))}
            </ul>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <DetailRow
                label="Current Interest"
                value={lead.latestInterest ? lead.latestInterest.replaceAll("_", " ") : "Pending"}
              />
              <DetailRow
                label="Connectivity"
                value={lead.latestConnectivity ? lead.latestConnectivity.replaceAll("_", " ") : "Not called"}
              />
              <DetailRow
                label="Next Follow-up"
                value={lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleString("en-IN") : "None scheduled"}
              />
            </div>
          </div>

          {/* Consent & Permissions */}
          <div className="crm-card p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Consent & Suppression Status
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone={lead.allowCall && !lead.isDnc ? "success" : "danger"}>
                Calls: {lead.allowCall && !lead.isDnc ? "Allowed" : "Blocked"}
              </Badge>
              <Badge tone={lead.allowWhatsapp ? "info" : "neutral"}>
                WhatsApp: {lead.allowWhatsapp ? "Opted-in" : "No"}
              </Badge>
              <Badge tone={lead.allowEmail ? "info" : "neutral"}>
                Email: {lead.allowEmail ? "Opted-in" : "No"}
              </Badge>
            </div>
            {lead.consentNotes && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">{lead.consentNotes}</p>
            )}
            {lead.isDnc && lead.dncReason && (
              <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                Suppression Reason: {lead.dncReason}
              </p>
            )}
          </div>

          {/* Counselling & Admission */}
          <div id="admission" className="crm-card scroll-mt-24 p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Counselling & Admission Stage
            </h2>
            <div className="space-y-2.5">
              <AdmissionLink lead={lead}/>
              {lead.stage !== "ADMITTED" && <label className="block text-xs">Counselling date and time (IST)
                <input type="datetime-local" value={visitTime} onChange={e=>setVisitTime(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2"/>
              </label>}
              <button
                type="button"
                hidden={lead.stage === "ADMITTED"}
                disabled={submitting || lead.isDnc || !visitTime}
                onClick={handleBookCounselling}
                className="h-9 w-full rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
              >
                Book counselling
              </button>

              {lead.counsellingBookings && lead.counsellingBookings.length > 0 && (
                <div className="space-y-2 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-900">
                  {lead.counsellingBookings.slice(0, 3).map((b) => (
                    <div key={b.id} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {new Date(b.scheduledAt).toLocaleDateString("en-IN")} ({b.mode})
                        </span>
                        <Badge
                          tone={
                            b.status === "ATTENDED"
                              ? "success"
                              : b.status === "NO_SHOW"
                                ? "danger"
                                : "info"
                          }
                        >
                          {b.status}
                        </Badge>
                      </div>
                      {b.status === "BOOKED" && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleMarkCounsellingStatus(b.id, "ATTENDED")}
                            className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-slate-950 dark:text-emerald-300"
                          >
                            Attended
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMarkCounsellingStatus(b.id, "NO_SHOW")}
                            className="rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:border-rose-800 dark:bg-slate-950 dark:text-rose-300"
                          >
                            No Show
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {lead.canConfirm && lead.stage !== "ADMITTED" && <label className="block text-xs">Admission batch
                <input maxLength={100} placeholder={lead.academicCycle || "Optional"} value={batch} onChange={e=>setBatch(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2"/>
              </label>}
              {lead.stage !== "ADMITTED" ? lead.canConfirm && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleRecordAdmission}
                  className="h-9 w-full rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Confirm Student Admission
                </button>
              ) : (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-center text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                  Admitted ({lead.admissions?.[0]?.telecallingInfluenced ? "Telecalling-Influenced" : "Enrolled"})
                </div>
              )}
            </div>
          </div>

          {/* Quick WhatsApp / Course Link Share */}
          <div className="crm-card p-5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Course & Survey Share
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Official WhatsApp Business API sends from{" "}
              <Link href="/communications" className="font-medium text-blue-600 hover:underline dark:text-blue-400">
                Communications Hub
              </Link>{" "}
              once Meta Cloud tokens are configured. Copy this verified course link for opted-in leads.
            </p>
            <button
              type="button"
              disabled={!lead.allowWhatsapp || lead.isDnc}
              onClick={handleCopyFollowUpMessage}
              className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedMsg ? "Copied Verified Message!" : "Copy Approved Course Link"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
      <dt className="shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`min-w-0 text-right font-medium text-slate-900 dark:text-slate-100 ${
          mono ? "mono-code whitespace-nowrap text-[11px]" : "break-words"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
