"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, ArrowRightLeft, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";

type Category = "untouched" | "warm" | "callbacks" | "not_connected";

interface Counts {
  untouched: number;
  warm: number;
  callbacks: number;
  overdue: number;
  notConnected: number;
  allActive: number;
}

interface Teammate {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
}

export function HandoverButton({
  agentId,
  agentName,
  teammates,
  onDone,
  label = "Cover / Handover",
  compact = false,
}: {
  agentId: string;
  agentName: string;
  teammates: Teammate[];
  onDone: () => void;
  label?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selected, setSelected] = useState<Category[]>(["callbacks", "warm", "untouched"]);
  const [mode, setMode] = useState<"reassign_team_rr" | "manual_agent" | "return_to_reserve">(
    "reassign_team_rr",
  );
  const [targetAgentId, setTargetAgentId] = useState("");
  const [markUrgent, setMarkUrgent] = useState(true);
  const [reason, setReason] = useState("Absent today — priority handover");
  const [preview, setPreview] = useState<{ count: number; callbackTasksCount: number } | null>(null);

  const coveringOptions = teammates.filter(
    (t) => t.id !== agentId && t.isActive && ["TELECALLER", "COUNSELLOR"].includes(t.role),
  );

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    setSuccess("");
    setPreview(null);
    apiFetch<{ counts: Counts }>(`/api/v1/assignments/handover?fromAgentId=${agentId}`)
      .then((res) => setCounts(res.counts))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load caller queue"))
      .finally(() => setLoading(false));
  }, [open, agentId]);

  const toggleCat = (cat: Category) => {
    setPreview(null);
    setSelected((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const runHandover = async (isPreview: boolean) => {
    if (selected.length === 0) {
      setError("Pick at least one category to hand over.");
      return;
    }
    if (mode === "manual_agent" && !targetAgentId) {
      setError("Select a covering teammate.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await apiFetch<{
        count?: number;
        callbackTasksCount?: number;
        movedCount?: number;
        urgentCount?: number;
        recipients?: { name: string; count: number }[];
      }>("/api/v1/assignments/handover", {
        method: "POST",
        body: JSON.stringify({
          fromAgentId: agentId,
          categories: selected,
          mode,
          targetAgentId: mode === "manual_agent" ? targetAgentId : null,
          markUrgent,
          preview: isPreview,
          reason: reason.trim() || "Absent today — priority handover",
        }),
      });
      if (isPreview) {
        setPreview({
          count: res.count ?? 0,
          callbackTasksCount: res.callbackTasksCount ?? 0,
        });
      } else {
        const dest = res.recipients?.length
          ? res.recipients.map((r) => `${r.name}: ${r.count}`).join(", ")
          : "shared reserve";
        setSuccess(
          `Moved ${res.movedCount ?? 0} lead(s) (${res.urgentCount ?? 0} flagged urgent) → ${dest}.`,
        );
        setTimeout(() => {
          setOpen(false);
          onDone();
        }, 900);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Handover failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? "inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
            : "inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
        }
      >
        <ArrowRightLeft className="h-3 w-3 shrink-0" />
        {label}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]"
            onClick={() => !submitting && setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Priority handover from ${agentName}`}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">Priority Handover · {agentName}</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Move an absent caller&apos;s active work to teammates. Call history &amp; notes stay intact.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close handover modal"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {loading ? (
                <p className="py-6 text-center text-xs text-[var(--text-secondary)]">Checking queue breakdown…</p>
              ) : counts ? (
                <div className="mt-4 space-y-4 text-xs">
                  {counts.allActive === 0 ? (
                    <div className="rounded-xl bg-[var(--bg-subtle)] p-4 text-center text-[var(--text-secondary)]">
                      No active leads currently assigned to {agentName}.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <p className="font-semibold">1. What should be handed over?</p>
                        {(
                          [
                            {
                              id: "callbacks" as const,
                              title: `Callbacks & Overdue (${counts.callbacks})`,
                              sub: counts.overdue > 0 ? `${counts.overdue} overdue right now!` : "Scheduled follow-ups",
                              alert: counts.overdue > 0,
                            },
                            {
                              id: "warm" as const,
                              title: `Interested & Warm (${counts.warm})`,
                              sub: "Interested, demo, counselling, parent call",
                              alert: counts.warm > 0,
                            },
                            {
                              id: "untouched" as const,
                              title: `Fresh Untouched (${counts.untouched})`,
                              sub: "Not called yet",
                              alert: false,
                            },
                            {
                              id: "not_connected" as const,
                              title: `Not-Connected Retries (${counts.notConnected})`,
                              sub: "No answer, busy, switched off",
                              alert: false,
                            },
                          ] as const
                        ).map((opt) => (
                          <label
                            key={opt.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${
                              selected.includes(opt.id)
                                ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
                                : "border-[var(--border-default)]"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={selected.includes(opt.id)}
                              onChange={() => toggleCat(opt.id)}
                              className="mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold flex items-center gap-1.5">
                                <span>{opt.title}</span>
                                {opt.alert && <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />}
                              </div>
                              <p className="text-[11px] text-[var(--text-secondary)]">{opt.sub}</p>
                            </div>
                          </label>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <p className="font-semibold">2. Assign to</p>
                        <select
                          value={mode}
                          onChange={(e) => {
                            setPreview(null);
                            setMode(e.target.value as typeof mode);
                          }}
                          className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium"
                        >
                          <option value="reassign_team_rr">Round-robin across active teammates</option>
                          <option value="manual_agent">Specific covering teammate</option>
                          <option value="return_to_reserve">Return to unassigned Priority Reserve</option>
                        </select>
                        {mode === "manual_agent" && (
                          <select
                            value={targetAgentId}
                            onChange={(e) => setTargetAgentId(e.target.value)}
                            className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs"
                          >
                            <option value="">Choose covering teammate…</option>
                            {coveringOptions.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <label className="flex items-start gap-2 rounded-xl bg-amber-50/70 p-2.5 text-[11px] text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
                        <input
                          type="checkbox"
                          checked={markUrgent}
                          onChange={(e) => setMarkUrgent(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          <strong>Flag warm &amp; overdue leads as Urgent Priority</strong> so teammates see them first in Priority Leads &amp; Callbacks.
                        </span>
                      </label>

                      <label className="block space-y-1">
                        <span className="font-semibold">Audit Reason</span>
                        <input
                          type="text"
                          value={reason}
                          maxLength={200}
                          onChange={(e) => setReason(e.target.value)}
                          className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs"
                        />
                      </label>

                      {preview && (
                        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-blue-950 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
                          <strong>Preview:</strong> {preview.count} unique lead(s) will move
                          {preview.callbackTasksCount > 0 ? ` (with ${preview.callbackTasksCount} pending callback task(s))` : ""}.
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : null}

              {error && <p className="mt-3 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">{error}</p>}
              {success && <p className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">{success}</p>}

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setOpen(false)}
                  className="h-9 rounded-lg border border-[var(--border-default)] px-3 text-xs font-medium"
                >
                  Cancel
                </button>
                {counts && counts.allActive > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={submitting || selected.length === 0}
                      onClick={() => void runHandover(true)}
                      className="h-9 rounded-lg border border-blue-400 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40 dark:text-blue-300"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      disabled={submitting || selected.length === 0 || (mode === "manual_agent" && !targetAgentId)}
                      onClick={() => void runHandover(false)}
                      className="h-9 rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
                    >
                      {submitting ? "Moving…" : "Confirm Handover"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
