"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { UserPlus, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";

interface AssignableUser {
  id: string;
  name: string;
  role: string;
}

export function QuickAssignButton({
  targetAgentId: initialAgentId = "",
  targetAgentName,
  callers,
  onDone,
  label = "+ Assign",
  compact = false,
  className,
}: {
  targetAgentId?: string;
  targetAgentName?: string;
  callers: AssignableUser[];
  onDone: () => void;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [districts, setDistricts] = useState<{ district: string; unassigned: number }[]>([]);
  const [mode, setMode] = useState<"MANUAL" | "ROUND_ROBIN">(initialAgentId ? "MANUAL" : "ROUND_ROBIN");
  const [agentId, setAgentId] = useState(initialAgentId);
  const [district, setDistrict] = useState("");
  const [count, setCount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setDoneMsg("");
    setAgentId(initialAgentId);
    setMode(initialAgentId ? "MANUAL" : "ROUND_ROBIN");
    apiFetch<{ districts: { district: string; unassigned: number }[] }>("/api/v1/leads/districts")
      .then((res) => setDistricts(res.districts.filter((d) => d.unassigned > 0)))
      .catch(() => setDistricts([]));
  }, [open, initialAgentId]);

  const totalUnassigned = districts.reduce((s, d) => s + d.unassigned, 0);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "MANUAL" && !agentId) {
      setError("Pick a telecaller.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch<{ assignedCount: number; skippedCount: number }>(
        "/api/v1/assignments/quick-assign",
        {
          method: "POST",
          body: JSON.stringify({
            count: Number(count),
            district: district || null,
            mode,
            targetAgentId: mode === "MANUAL" ? agentId : null,
          }),
        },
      );
      setDoneMsg(
        `Assigned ${res.assignedCount} student(s)${res.skippedCount > 0 ? ` (${res.skippedCount} skipped due to cap/DNC)` : ""}.`,
      );
      setTimeout(() => {
        setOpen(false);
        onDone();
      }, 750);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not assign leads");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          (compact
            ? "inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
            : "inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700")
        }
      >
        <UserPlus className="h-3.5 w-3.5 shrink-0" />
        {label}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]"
            onClick={() => !busy && setOpen(false)}
          >
            <form
              onSubmit={handleAssign}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[86dvh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] px-5 py-4">
                <div>
                  <h2 className="text-base font-bold">
                    Assign Leads{targetAgentName ? ` → ${targetAgentName}` : ""}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Assign fresh students from your team reserve or shared pool.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close assign modal"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3 overflow-y-auto px-5 py-4 text-xs">
                {!initialAgentId && (
                  <label className="block space-y-1">
                    <span className="font-semibold">Assign To</span>
                    <select
                      value={mode === "ROUND_ROBIN" ? "ROUND_ROBIN" : agentId}
                      onChange={(e) => {
                        if (e.target.value === "ROUND_ROBIN") {
                          setMode("ROUND_ROBIN");
                          setAgentId("");
                        } else {
                          setMode("MANUAL");
                          setAgentId(e.target.value);
                        }
                      }}
                      className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs"
                    >
                      <option value="ROUND_ROBIN">Round Robin (Active Team Callers)</option>
                      {callers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="font-semibold">District</span>
                  <select
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs"
                  >
                    <option value="">Any District ({totalUnassigned.toLocaleString("en-IN")})</option>
                    {districts.map((d) => (
                      <option key={d.district} value={d.district}>
                        {d.district === "(UNSPECIFIED)" ? "District unknown" : d.district} ({d.unassigned.toLocaleString("en-IN")})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-semibold">Number of Students</span>
                  <select
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs"
                  >
                    <option value="5">5 students</option>
                    <option value="10">10 students</option>
                    <option value="20">20 students</option>
                    <option value="30">30 students</option>
                    <option value="50">50 students</option>
                  </select>
                </label>

                {error && <p className="rounded-lg bg-rose-50 p-2.5 text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">{error}</p>}
                {doneMsg && <p className="rounded-lg bg-emerald-50 p-2.5 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">{doneMsg}</p>}
              </div>

              <div className="flex justify-end gap-2 border-t border-[var(--border-default)] px-5 py-3.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                  className="h-9 rounded-lg border border-[var(--border-default)] px-3.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {busy ? "Assigning…" : `Assign ${count}`}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
