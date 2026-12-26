"use client";
import {AdmissionLink} from "@/components/AdmissionLink";

import { useManualTiming } from "@/components/ui/ManualTiming";
import { MobileCall, DialReview, recordDial, ReasonSheet } from "@/components/ui/MobileCall";
import React, { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type {
  ConnectivityDisposition,
  InterestDisposition,
  WhoSpoke,
} from "@prisma/client";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  RefreshCw,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import {
  CONNECTIVITY_DISPOSITIONS,
  formatEnumLabel,
  INTEREST_DISPOSITIONS,
  OBJECTION_TAG_OPTIONS,
  pluralize,
  WHO_SPOKE_OPTIONS,
} from "@/lib/crm-constants";
import { formatIstDateTimeLocal } from "@/lib/date-ist";
import { useUi } from "@/components/providers/UiProvider";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface QueueLead {
  latestInterest?:string|null;
  id: string;
  leadCode: string;
  studentName: string;
  guardianName: string | null;
  primaryPhoneE164: string | null;
  primaryPhoneDisplay: string;
  guardianPhoneDisplay: string;
  guardianPhoneE164: string | null;
  city: string | null;
  district?: string | null;
  coachingType?: string;
  preferredLanguage: string;
  stage: string;
  leadScore: number;
  totalCallAttempts: number;
  isDnc: boolean;
  allowWhatsapp: boolean;
  nextFollowUpAt: string | null;
  course: { code: string; name: string } | null;
}

type QueueFilter = "untouched" | "all_active";

function getCallScript(
  lead: QueueLead,
  lang: "en" | "te",
): { opener: string; discovery: string[]; close: string } {
  const course = lead.course?.code ?? "EAPCET / NEET / POLYCET";
  const place = lead.district ?? lead.city ?? "Hyderabad / Telangana";
  if (lang === "te") {
    return {
      opener: `నమస్కారం! రాచకొండ సొల్యూషన్స్ అడ్మిషన్స్ డెస్క్ నుండి మాట్లాడుతున్నాము. ${lead.studentName} గారు ${course} కోచింగ్ కోసం ఎంక్వైరీ చేశారు కదా. నేను విద్యార్థి లేదా తల్లిదండ్రులతో మాట్లాడుతున్నానా?`,
      discovery: [
        `లక్ష్య పరీక్ష సంవత్సరం & బ్యాచ్ (ఆన్‌లైన్ / ఆఫ్‌లైన్) నిర్ధారించండి.`,
        `ప్రస్తుత తరగతి (SSC / Inter) మరియు ఊరు (${place}) అడగండి.`,
        `ఫ్రీ కోచింగ్ అర్హత మరియు ₹2,500 రిజిస్ట్రేషన్ వివరాలు తెలియజేయండి.`,
      ],
      close: `ఇన్‌స్టిట్యూట్ విజిట్ / ఫ్రీ కౌన్సెలింగ్ స్లాట్ బుక్ చేసి, WhatsApp‌లో వివరాలు పంపడానికి అనుమతి తీసుకోండి.`,
    };
  }
  return {
    opener: `Namaskaram! Speaking from Rachakonda Admissions Desk regarding ${lead.studentName}'s ${course} coaching enquiry. Am I speaking with ${lead.studentName} or parent/guardian?`,
    discovery: [
      `Confirm target exam year and preferred batch (Online / Offline / Hybrid).`,
      `Ask current academic class/inter score & preferred location (${place}).`,
      `Check if parent/guardian needs a counselling call or Free vs Paid coaching details.`,
    ],
    close: `Offer a free 15-minute academic counselling / institute visit slot and confirm WhatsApp permission.`,
  };
}

const RETRY_BACKLOG_STATUSES = new Set([
  "NO_ANSWER",
  "BUSY",
  "SWITCHED_OFF",
  "NOT_REACHABLE",
  "OUT_OF_COVERAGE",
  "CALL_DROPPED",
]);

const TE_OBJECTIONS: Record<string, string> = {
  FEES_2500: "₹2,500 ఫీజు ఎందుకు?",
  COURSE_TIMINGS: "బ్యాచ్ సమయాలు",
  RANK_ELIGIBILITY: "ర్యాంక్ / అర్హత",
  HOSTEL_DISTANCE: "హాస్టల్ / దూరం",
  PARENT_DISCUSSION: "తల్లిదండ్రుల చర్చ",
  NEEDS_DEMO: "డెమో క్లాస్ కావాలి",
  JOINED_OTHER: "వేరే చోట చేరారు",
  OTHER: "ఇతర కారణం",
};

export default function PowerDialerPage() {
  return <React.Suspense fallback={<p>Loading call list…</p>}><CallList /></React.Suspense>;
}

function CallList() {
  const student = useSearchParams().get("student");
  const { showToast } = useUi();
  const [filterMode, setFilterMode] = useState<QueueFilter>("all_active");
  const [queue, setQueue] = useState<QueueLead[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [lang, setLang] = useState<"en" | "te">("en");

  useEffect(() => {
    const saved = window.localStorage.getItem("rc_dialer_lang");
    if (saved === "te" || saved === "en") setLang(saved);
  }, []);

  const toggleLang = (next: "en" | "te") => {
    setLang(next);
    window.localStorage.setItem("rc_dialer_lang", next);
  };

  const router = useRouter();
  const timing = useManualTiming();
  const attemptKey = React.useRef<string | null>(null);
  const [dialTarget, setDialTarget] = useState<"PRIMARY" | "GUARDIAN">("PRIMARY");
  const [missed, setMissed] = useState(false);

  // Disposition form
  const [connectivity, setConnectivity] = useState<ConnectivityDisposition | "">("");
  const [interest, setInterest] = useState<InterestDisposition | "">("");
  const [whoSpoke, setWhoSpoke] = useState<WhoSpoke>("STUDENT");
  const [objectionTags, setObjectionTags] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [followUpDueAt, setFollowUpDueAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [pendingId, setPendingId] = useState("");
  const [lastRecap, setLastRecap] = useState<{
    leadId: string;
    studentName: string;
    connectivity: string;
    interest: string | null;
    talkSeconds: number;
    ringingSeconds: number;
    notes: string;
    timingSource: string;
    emailSent: boolean;
    emailProvider: string | null;
    emailReason: string | null;
    whatsappUrl: string | null;
    canOpenForm: boolean;
  } | null>(null);
  const [sendingBrochure, setSendingBrochure] = useState(false);

  const dirty=!!(connectivity||notes.trim()||interest||followUpDueAt||missed);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  const queueVersion=React.useRef(0);
  const [focused,setFocused]=useState(false);
  const loadQueue = useCallback(async () => {
    const version=++queueVersion.current;
    setLoading(true);
    setError(null);
    try {
      setFocused(Boolean(student));
      if (student) {
        const result=await apiFetch<{lead:QueueLead & {allowCall:boolean}}>("/api/v1/leads/"+encodeURIComponent(student));
        if(version!==queueVersion.current)return;
        if (!result.lead.allowCall || result.lead.isDnc || ["ADMITTED","CLOSED_NOT_CONVERTED"].includes(result.lead.stage))
          throw new ApiError(409,"UNAVAILABLE","This student is no longer available for calling.");
        setQueue([result.lead]);
        setIndex(0);
        resetCallState();
        if (new URLSearchParams(window.location.search).get("target") === "GUARDIAN" && result.lead.guardianPhoneE164) {
          setDialTarget("GUARDIAN");
        }
        return;
      }
      const res = await apiFetch<{ items: QueueLead[] }>(`/api/v1/leads?queue=${filterMode}&pageSize=50`);
      if(version!==queueVersion.current)return;
      setQueue(res.items);
      resetCallState();
      setIndex(0);
    } catch (err) {
      if(version!==queueVersion.current)return;
      setQueue([]);
      setError(err instanceof ApiError ? err.message : "Failed to load calling queue");
    } finally {
      if(version===queueVersion.current)setLoading(false);
    }
  }, [filterMode, student]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (timing.deviceConnected === true) {
      setMissed(false);
      setConnectivity("CONNECTED");
    } else if (timing.deviceConnected === false) {
      setMissed(true);
      setConnectivity("NO_ANSWER");
      setInterest("");
    }
  }, [timing.deviceConnected]);

  const currentLead = queue[index] ?? null;

  function resetCallState() {
    timing.reset();
    setConnectivity("");
    setInterest("");
    setWhoSpoke("STUDENT");
    setDialTarget("PRIMARY");
    attemptKey.current = null;
    setMissed(false);
    setObjectionTags([]);
    setNotes("");
    setFollowUpDueAt("");
  }

  const setQuickFollowUp = (preset: "1h" | "6h" | "evening" | "tomorrow_am" | "2d") => {
    const now = new Date();
    let target = new Date(now.getTime() + 3600_000);
    if (preset === "6h") {
      target = new Date(now.getTime() + 6 * 3600_000);
    } else if (preset === "evening") {
      const istStr = formatIstDateTimeLocal(now).slice(0, 10);
      target = new Date(`${istStr}T18:00:00+05:30`);
      if (target.getTime() <= now.getTime()) {
        target = new Date(target.getTime() + 86_400_000);
      }
    } else if (preset === "tomorrow_am") {
      const tomorrow = new Date(now.getTime() + 86_400_000);
      const istStr = formatIstDateTimeLocal(tomorrow).slice(0, 10);
      target = new Date(`${istStr}T10:00:00+05:30`);
    } else if (preset === "2d") {
      const plus2 = new Date(now.getTime() + 2 * 86_400_000);
      const istStr = formatIstDateTimeLocal(plus2).slice(0, 10);
      target = new Date(`${istStr}T11:00:00+05:30`);
    }
    setFollowUpDueAt(formatIstDateTimeLocal(target));
  };

  const handleSaveAndNext = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const openStudent = (e?.nativeEvent as SubmitEvent | undefined)?.submitter?.getAttribute("value") === "student";
    if (!currentLead || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const isConn = connectivity === "CONNECTED";
      if (!connectivity || (isConn && !interest)) throw new Error("Select a result");
      const outcomePayload = {
        ...timing.payload(isConn),
        connectivityDisposition: connectivity,
        interestDisposition: isConn ? interest : null,
        whoSpoke: isConn ? whoSpoke : "UNKNOWN",
        objectionTags: isConn ? objectionTags : [],
        agentNotes: notes || null,
        followUpDueAt: !terminal && followUpDueAt ? new Date(`${followUpDueAt}:00+05:30`).toISOString() : null,
        followUpReason: !terminal && followUpDueAt ? "Mobile callback" : null,
      };
      attemptKey.current ??= crypto.randomUUID();
      const saveRes = await apiFetch<{
        brochureNotification?: {
          eligible: boolean;
          emailSent: boolean;
          emailProvider: string | null;
          emailReason: string | null;
          whatsappUrl: string | null;
        } | null;
      }>(`/api/v1/leads/${currentLead.id}/calls`, {
        method: "POST",
        headers: { "Idempotency-Key": attemptKey.current },
        body: JSON.stringify({ mode: "manual", dialedNumberType: dialTarget, outcome: outcomePayload }),
      });
      attemptKey.current = null;
      window.dispatchEvent(new Event("dial-update"));

      const b = saveRes?.brochureNotification ?? null;
      const recapData = {
        leadId: currentLead.id,
        studentName: currentLead.studentName,
        connectivity,
        interest: isConn && interest ? interest : null,
        talkSeconds: isConn ? (outcomePayload.connectedDurationSeconds ?? 0) : 0,
        ringingSeconds:
          "ringingSeconds" in outcomePayload && typeof outcomePayload.ringingSeconds === "number"
            ? outcomePayload.ringingSeconds
            : 0,
        notes: notes.trim(),
        timingSource:
          "timingSource" in outcomePayload && typeof outcomePayload.timingSource === "string"
            ? outcomePayload.timingSource
            : "MANUAL",
        emailSent: b?.emailSent ?? false,
        emailProvider: b?.emailProvider ?? null,
        emailReason: b?.emailReason ?? null,
        whatsappUrl: b?.whatsappUrl ?? null,
        canOpenForm:
          isConn &&
          Boolean(interest) &&
          ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_COUNSELLING", "WANTS_DEMO"].includes(interest),
      };
      setLastRecap(recapData);

      if (openStudent) {
        showToast({title:"Call saved",tone:"success"});
        resetCallState();
        router.push(isConn && ["INTERESTED","HIGHLY_INTERESTED","WANTS_COUNSELLING"].includes(interest) ? `/admissions/new?leadId=${currentLead.id}` : `/leads/${currentLead.id}#admission`);
        return;
      }
      const savedName = currentLead.studentName;
      resetCallState();

      const isRetryBacklog = RETRY_BACKLOG_STATUSES.has(connectivity);
      if (focused) {
        setQueue([]);
        showToast({
          title: recapData.emailSent
            ? `Saved ${savedName} · Brochure email sent`
            : isRetryBacklog
              ? `Not connected (${formatEnumLabel(connectivity)}) — moved to Retry Backlog`
              : `Saved call for ${savedName}`,
          tone: "success",
        });
        const filters = new URLSearchParams(window.location.search).get("filters");
        router.replace(filters ? "/leads?" + new URLSearchParams(filters).toString() : "/leads");
        return;
      }
      if (index + 1 < queue.length) {
        setQueue(queue.filter(l => l.id !== currentLead.id));
        window.scrollTo(0, 0);
        showToast({
          title: recapData.emailSent
            ? `Saved ${savedName} · Brochure email sent (${recapData.emailProvider})`
            : isRetryBacklog
              ? `Not connected — moved to Retry Backlog · next student ready`
              : `Saved ${savedName} — next student ready`,
          tone: "success",
        });
      } else {
        showToast({
          title: isRetryBacklog
            ? `Not connected — moved to Retry Backlog · batch completed`
            : `Saved ${savedName} — batch completed`,
          tone: "success",
        });
        await loadQueue();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save disposition";
      setError(msg);
      showToast({ title: msg, tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const pending = !!currentLead && pendingId === currentLead.id;
  const terminal = INTEREST_DISPOSITIONS.some((i) => i.value === interest && i.suggestedStage === "CLOSED_NOT_CONVERTED");
  const resultLabel = INTEREST_DISPOSITIONS.find((i) => i.value === interest)?.label;
  const goToResult = () => document.getElementById("manual-outcome")?.scrollIntoView({ block: "start", behavior: "smooth" });
  const canSave = !!connectivity && (connectivity !== "CONNECTED" || (!!interest && (interest !== "CALLBACK_REQUESTED" || !!followUpDueAt)));
  const isConnected = connectivity === "CONNECTED";
  const progressPct = queue.length > 0 ? Math.round(((index + 1) / queue.length) * 100) : 0;

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Mobile call list
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Call from your mobile, then return here to save the result.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => toggleLang("en")}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                lang === "en" ? "bg-slate-900 text-white dark:bg-blue-600" : "text-slate-600 dark:text-slate-300"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => toggleLang("te")}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                lang === "te" ? "bg-slate-900 text-white dark:bg-blue-600" : "text-slate-600 dark:text-slate-300"
              }`}
            >
              తెలుగు
            </button>
          </div>
          <div className={focused?"hidden":"inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"}>
            <button
              type="button"
              disabled={dirty || submitting || loading} onClick={() => setFilterMode("untouched")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                filterMode === "untouched"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {lang === "te" ? "కొత్తవి" : "Untouched"}
            </button>
            <button
              type="button"
              disabled={dirty || submitting || loading} onClick={() => setFilterMode("all_active")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                filterMode === "all_active"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {lang === "te" ? "అన్నీ" : "Due + new"}
            </button>
          </div>
          <button
            type="button"
            disabled={dirty || submitting || loading} onClick={loadQueue}
            aria-label="Reload calling queue"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={currentLead ? () => setError(null) : loadQueue} />}

      {skipOpen && currentLead && (
        <ReasonSheet
          student={currentLead.studentName}
          dirty={dirty}
          pending={pending}
          action="SKIP"
          close={() => setSkipOpen(false)}
          onResult={
            pending || dirty
              ? () => {
                  setSkipOpen(false);
                  goToResult();
                }
              : undefined
          }
          submit={async (reason) => {
            await recordDial(currentLead.id, "SKIP", dialTarget, reason);
            resetCallState();
            setError(null);
            if (focused || queue.length === 1) {
              const filters = new URLSearchParams(window.location.search).get("filters");
              router.replace(filters ? "/leads?" + new URLSearchParams(filters).toString() : "/leads");
            } else {
              setIndex((index + 1) % queue.length);
              window.scrollTo(0, 0);
            }
            showToast({
              title: pending ? "Skipped · Finish later in Call history" : "Student skipped",
              tone: "success",
            });
          }}
        />
      )}
      <DialReview onPending={setPendingId} current={currentLead?.id} onTarget={setDialTarget} />
      {lastRecap && (
        <section
          role="status"
          className={`rounded-2xl border p-4 text-xs ${
            RETRY_BACKLOG_STATUSES.has(lastRecap.connectivity)
              ? "border-orange-300/80 bg-orange-50/90 text-orange-950 dark:border-orange-700/60 dark:bg-orange-950/40 dark:text-orange-100"
              : "border-emerald-300/70 bg-emerald-50/90 text-emerald-950 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-100"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span>
                  {RETRY_BACKLOG_STATUSES.has(lastRecap.connectivity)
                    ? `Moved to Retry Backlog: ${lastRecap.studentName}`
                    : `Last Call Saved: ${lastRecap.studentName}`}
                </span>
                <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] dark:bg-slate-900">
                  {formatEnumLabel(lastRecap.connectivity)}
                  {lastRecap.interest ? ` · ${formatEnumLabel(lastRecap.interest)}` : ""}
                </span>
                <span className="rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px]">
                  Talk {Math.floor(lastRecap.talkSeconds / 60)}m {lastRecap.talkSeconds % 60}s
                  {lastRecap.ringingSeconds > 0 ? ` (Ring ${lastRecap.ringingSeconds}s excl.)` : ""}
                </span>
                <span className="rounded-full bg-slate-900/10 px-2 py-0.5 text-[10px] dark:bg-white/10">
                  {lastRecap.timingSource === "ANDROID_LOG"
                    ? "Android Verified"
                    : lastRecap.timingSource === "ANDROID_FALLBACK"
                      ? "Fallback Flagged"
                      : "Manual"}
                </span>
              </div>
              {RETRY_BACKLOG_STATUSES.has(lastRecap.connectivity) && (
                <p className="mt-1 font-medium opacity-90">
                  Call not connected — queued in Retry Backlog so it can be retried later or reassigned to another team. Moved to next student.
                </p>
              )}
              {lastRecap.notes && (
                <p className="mt-1 opacity-85">Notes: {lastRecap.notes}</p>
              )}
              {lastRecap.emailSent && (
                <p className="mt-1 font-semibold text-emerald-800 dark:text-emerald-300">
                  Brochure &amp; training details email sent automatically via {lastRecap.emailProvider}.
                </p>
              )}
              {!lastRecap.emailSent && lastRecap.emailReason && (
                <p className="mt-1 text-[11px] opacity-80">
                  Email: {lastRecap.emailReason}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastRecap(null)}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {lastRecap.whatsappUrl && (
              <a
                href={lastRecap.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Send WhatsApp Brochure
              </a>
            )}
            {lastRecap.canOpenForm && !lastRecap.emailSent && (
              <button
                type="button"
                disabled={sendingBrochure}
                onClick={async () => {
                  setSendingBrochure(true);
                  try {
                    const r = await apiFetch<{ ok: boolean; provider: string | null }>(
                      `/api/v1/leads/${lastRecap.leadId}/send-brochure`,
                      { method: "POST" },
                    );
                    if (r.ok) {
                      setLastRecap((prev) =>
                        prev ? { ...prev, emailSent: true, emailProvider: r.provider, emailReason: null } : prev,
                      );
                      showToast({ title: `Brochure email sent via ${r.provider}`, tone: "success" });
                    }
                  } catch (err) {
                    showToast({
                      title: err instanceof ApiError ? err.message : "Could not send brochure email",
                      tone: "error",
                    });
                  } finally {
                    setSendingBrochure(false);
                  }
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-600/50 bg-white px-3 text-[11px] font-semibold text-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
              >
                {sendingBrochure ? "Sending…" : "Retry Brochure Email"}
              </button>
            )}
            {lastRecap.canOpenForm && (
              <Link
                href={`/admissions/new?leadId=${lastRecap.leadId}`}
                className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-3 text-[11px] font-semibold text-white hover:bg-blue-700"
              >
                Open Admission Form
              </Link>
            )}
            <Link
              href={`/leads/${lastRecap.leadId}`}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              View Last Call &amp; Profile
            </Link>
          </div>
        </section>
      )}
      {loading ? (
        <div className="crm-card">
          <LoadingRows rows={6} />
        </div>
      ) : !currentLead ? (
        <EmptyState
          title="Queue is clear"
          description="Check upcoming callbacks or request more leads from My day."
          action={
            <Link
              href="/workspace"
              className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white"
            >
              Go to My Workspace
            </Link>
          }
        />
      ) : (
        <>
          {/* Progress Strip */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
              {index + 1} / {queue.length}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={dirty || submitting || index === 0}
                onClick={() => {
                  resetCallState();
                  setIndex((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous student"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={submitting || skipOpen}
                onClick={() => setSkipOpen(true)}
                aria-label="Skip student"
                className="inline-flex h-11 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-blue-800 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Skip <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {currentLead.nextFollowUpAt && <p className="rounded-xl bg-amber-100 px-4 py-3 text-sm font-medium text-amber-900">Callback due · {formatIstDateTimeLocal(new Date(currentLead.nextFollowUpAt)).replace("T"," ")} IST</p>}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Calling Deck Student Card + Collapsible Script */}
            <div className="space-y-4 lg:col-span-5">
              <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-5 text-white shadow-lg">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-2.5 py-0.5 font-semibold text-blue-200">
                    <Sparkles className="h-3 w-3" /> Score {currentLead.leadScore}
                  </span>
                  <span className="text-[11px] font-medium text-slate-300">
                    {currentLead.district || currentLead.city || currentLead.preferredLanguage}
                  </span>
                </div>

                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">
                  {currentLead.studentName}
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  {currentLead.course?.code ?? "General"} · {currentLead.preferredLanguage}
                  {currentLead.city ? ` · ${currentLead.city}` : ""} ·{" "}
                  {pluralize(currentLead.totalCallAttempts, "prior call")}
                </p>

                <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl bg-slate-900 p-3 ring-1 ring-slate-800">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">Student</span>
                    <span className="mono-code font-semibold text-white">
                      {currentLead.primaryPhoneDisplay}
                    </span>
                  </div>
                  {currentLead.guardianPhoneE164 && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2 text-xs">
                      <span className="text-slate-400">
                        {currentLead.guardianName ? `Parent (${currentLead.guardianName})` : "Parent"}
                      </span>
                      <span className="mono-code font-semibold text-white">
                        {currentLead.guardianPhoneDisplay}
                      </span>
                    </div>
                  )}
                </div>

                {/* Desktop & Card Dial Controls */}
                <AdmissionLink lead={currentLead}/>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <select
                    value={dialTarget}
                    onChange={(e) => {timing.reset(); setDialTarget(e.target.value as "PRIMARY" | "GUARDIAN")}}
                    disabled={submitting || pending}
                    aria-label="Choose number to dial"
                    className="h-11 min-w-0 appearance-none rounded-xl border border-slate-700 bg-slate-900 pl-3 pr-8 text-xs font-semibold text-white"
                  >
                    <option value="PRIMARY">Dial Student</option>
                    {currentLead.guardianPhoneE164 && (
                      <option value="GUARDIAN">Dial Parent</option>
                    )}
                  </select>

                  <MobileCall pending={pending} leadId={currentLead.id} target={dialTarget} blocked={submitting} onBusy={setSubmitting} dial={timing.dial} number={dialTarget === "PRIMARY" ? currentLead.primaryPhoneDisplay : currentLead.guardianPhoneDisplay} />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  {currentLead.primaryPhoneE164 && currentLead.allowWhatsapp && !currentLead.isDnc ? (
                    <a
                      href={`https://wa.me/${currentLead.primaryPhoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(
                        lang === "te"
                          ? `నమస్కారం ${currentLead.studentName} గారు, రాచకొండ సొల్యూషన్స్ నుంచి మాట్లాడుతున్నాం. కోచింగ్ వివరాల కోసం ఇక్కడ సందేశం పంపండి.`
                          : `Namaskaram ${currentLead.studentName}, thank you for speaking with Rachakonda Solutions Admissions Desk regarding ${currentLead.course?.code ?? "EAPCET / NEET / POLYCET"} coaching. Reply here for brochure or institute visit details.`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-600/30"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  ) : (
                    <span />
                  )}
                  <Link
                    href={`/leads/${currentLead.id}`}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-300 hover:underline"
                  >
                    {lang === "te" ? "పూర్తి ప్రొఫైల్" : "Open full profile"} <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>

              {/* Collapsible Coaching Call Script */}
              <div className="crm-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setScriptOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span className="inline-flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Quick Call Script ({currentLead.course?.code ?? "General"})
                  </span>
                  {scriptOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {scriptOpen && (() => {
                  const script = getCallScript(currentLead, lang);
                  return (
                    <div className="space-y-2.5 border-t border-[var(--border-default)] px-4 py-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <p>
                        <strong className="text-slate-900 dark:text-slate-100">Opener:</strong>{" "}
                        {script.opener}
                      </p>
                      <ul className="list-disc space-y-1 pl-4">
                        {script.discovery.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                      <p>
                        <strong className="text-slate-900 dark:text-slate-100">Close:</strong>{" "}
                        {script.close}
                      </p>
                    </div>
                  );
                })()}
              </div>

            </div>

            {/* Right: One-Tap Disposition Sheet */}
            <form id="manual-outcome" style={{ scrollMarginTop: "6rem" }} onSubmit={handleSaveAndNext} className="crm-card space-y-5 p-5 lg:col-span-7">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {lang === "te" ? "1. కాల్ కలిసిందా?" : "1. Was the call connected?"}
                </h2>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={timing.deviceConnected === false}
                    onClick={() => { setMissed(false); setConnectivity("CONNECTED"); }}
                    className={`h-11 rounded-xl border text-xs font-bold transition-colors disabled:opacity-40 ${
                      isConnected
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                        : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    {lang === "te" ? "మాట్లాడారు" : "Connected"}
                  </button>
                  <button
                    type="button"
                    disabled={timing.deviceConnected === true}
                    onClick={() => {
                      setMissed(true); setConnectivity(""); setInterest("");
                    }}
                    className={`h-11 rounded-xl border text-xs font-bold transition-colors disabled:opacity-40 ${
                      missed
                        ? "border-amber-600 bg-amber-600 text-white shadow-xs"
                        : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    {lang === "te" ? "కలవలేదు" : "Not connected"}
                  </button>
                </div>

                {missed && (
                  <div className="mt-3 space-y-2">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {CONNECTIVITY_DISPOSITIONS.filter((d) => !d.isConnected && d.value !== "PROVIDER_FAILURE").map((d) => {
                        const selected = connectivity === d.value;
                        return (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() => setConnectivity(d.value)}
                            className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition-colors ${
                              selected
                                ? "border-amber-600 bg-amber-600 text-white shadow-xs"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {lang === "te"
                        ? "ఆటో-రీట్రై: No Answer / Busy / Switched Off అయితే 4 గంటల్లో మళ్లీ ఫాలో-అప్ ఆటోమేటిక్‌గా సెట్ అవుతుంది."
                        : "Auto-Retry: Saving No Answer / Busy / Switched Off automatically queues a retry in 4 hrs (max 5 attempts)."}
                    </p>
                  </div>
                )}
              </div>

              {timing.fields(isConnected)}
              {isConnected && (
                <>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      2. Who Spoke?
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {WHO_SPOKE_OPTIONS.filter((w) => w.value !== "UNKNOWN").map((w) => {
                        const selected = whoSpoke === w.value;
                        return (
                          <button
                            key={w.value}
                            type="button"
                            onClick={() => setWhoSpoke(w.value)}
                            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                              selected
                                ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                                : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                            }`}
                          >
                            {w.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      3. Student / Parent Interest
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {INTEREST_DISPOSITIONS.map((i) => {
                        const selected = interest === i.value;
                        return (
                          <button
                            key={i.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              setInterest(i.value);
                              if (i.suggestedStage === "CLOSED_NOT_CONVERTED") setFollowUpDueAt("");
                            }}
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                              selected
                                ? i.triggersDnc
                                  ? "border-rose-600 bg-rose-600 text-white shadow-xs"
                                  : "border-blue-600 bg-blue-600 text-white shadow-xs"
                                : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                            }`}
                          >
                            {i.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      4. Student / Parent Objections (Optional)
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-1.5">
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
                            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                              selected
                                ? "border-amber-600 bg-amber-600 text-white"
                                : "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
                            }`}
                          >
                            {lang === "te" ? TE_OBJECTIONS[tag.code] ?? tag.label : tag.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* Smart Follow-up Presets (IST) */}
              {!terminal && (
              <div className="border-t border-[var(--border-default)] pt-4">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <CalendarClock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  Schedule callback (IST){interest === "CALLBACK_REQUESTED" ? " · Required" : ""}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[
                    { key: "1h", label: lang === "te" ? "1 గంటలో" : "In 1 hr" },
                    { key: "6h", label: lang === "te" ? "6 గంటల్లో" : "In 6 hr" },
                    { key: "evening", label: lang === "te" ? "సాయంత్రం 6" : "Evening 6 PM" },
                    { key: "tomorrow_am", label: lang === "te" ? "రేపు 10 AM" : "Tomorrow 10 AM" },
                    { key: "2d", label: lang === "te" ? "2 రోజుల్లో" : "In 2 Days" },
                  ].map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() =>
                        setQuickFollowUp(chip.key as "1h" | "6h" | "evening" | "tomorrow_am" | "2d")
                      }
                      className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {chip.label}
                    </button>
                  ))}
                  {followUpDueAt && (
                    <button
                      type="button"
                      onClick={() => setFollowUpDueAt("")}
                      className="rounded-full px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  value={followUpDueAt}
                  onChange={(e) => setFollowUpDueAt(e.target.value)}
                  aria-label="Follow-up date and time in IST"
                  required={interest === "CALLBACK_REQUESTED"}
                  className="mt-2.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs sm:w-64 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              )}

              <div>
                <label
                  htmlFor="dialer-notes"
                  className="mb-1.5 block text-xs font-bold text-slate-900 dark:text-slate-100"
                >
                  Quick Call Notes
                </label>
                <textarea
                  id="dialer-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Parent asked about hostel fees, prefers morning batch…"
                  className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
              {/* Desktop & Mobile Save Actions — Save Only is ALWAYS primary! */}
              <div className="space-y-2.5 border-t border-[var(--border-default)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-sm font-semibold">
                    {resultLabel || (!connectivity ? "Choose a call result" : isConnected ? "Choose student interest" : connectivity.replaceAll("_", " "))}
                    {interest === "CALLBACK_REQUESTED" && !followUpDueAt ? " · Select a callback time" : ""}
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !canSave}
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--brand-primary)] px-6 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                  >
                    {submitting ? "Saving…" : focused ? "Save call" : "Save Outcome & Next"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {isConnected && interest && ["INTERESTED", "HIGHLY_INTERESTED", "WANTS_COUNSELLING"].includes(interest) && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                    <p className="text-[11px] leading-relaxed text-emerald-900 dark:text-emerald-200">
                      <strong>Student not ready to pay now?</strong> Just tap <strong>Save Outcome &amp; Next</strong> — they stay safely in <strong>My leads → Interested / Ready for Form</strong> so you can fill the form later.
                    </p>
                    <button
                      type="submit"
                      value="student"
                      disabled={!canSave || submitting}
                      className="mt-2 inline-flex w-full items-center justify-center rounded-lg border border-emerald-600 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                    >
                      Only if ready to apply now → Save &amp; Open Admission Form
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>

          {/* Mobile Sticky Thumb-Zone Bar (sits cleanly above bottom tab bar) */}
          <div className="dial-actions fixed right-0 bottom-16 left-0 z-20 flex items-center gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)]/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
            <MobileCall pending={pending} leadId={currentLead.id} target={dialTarget} blocked={submitting} onBusy={setSubmitting} dial={timing.dial} number={dialTarget === "PRIMARY" ? currentLead.primaryPhoneDisplay : currentLead.guardianPhoneDisplay} />
            <button
              type="submit" form="manual-outcome"
              disabled={submitting || !canSave}
              className="inline-flex h-11 flex-[1.6] items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] text-xs font-bold text-white disabled:opacity-50"
            >
              {submitting ? "Saving…" : focused ? "Save call" : "Save & Next"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
