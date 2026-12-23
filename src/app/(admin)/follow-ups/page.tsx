"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CalendarClock, Check, RotateCcw } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { formatEnumLabel } from "@/lib/crm-constants";
import { formatIstDateTimeLocal } from "@/lib/date-ist";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface FollowUpItem {
  id: string;
  dueAt: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  status: "PENDING" | "COMPLETED" | "RESCHEDULED" | "CANCELLED";
  reason: string;
  rescheduleCount: number;
  lead: {
    id: string;
    leadCode: string;
    studentName: string;
    primaryPhoneDisplay: string;
    course: { code: string } | null;
  };
  assignedTo: { id: string; name: string };
}

type Bucket = "overdue" | "today" | "upcoming" | "completed" | "all";

export default function FollowUpsPage() {
  const params = useSearchParams();
  const [bucket, setBucket] = useState<Bucket>(params.get("bucket") === "overdue" ? "overdue" : "all");
  const [items, setItems] = useState<FollowUpItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rescheduleTarget, setRescheduleTarget] = useState<FollowUpItem | null>(null);
  const [nextDue, setNextDue] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: FollowUpItem[] }>(
        `/api/v1/follow-ups?bucket=${bucket}`,
      );
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load follow-ups");
    } finally {
      setLoading(false);
    }
  }, [bucket]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const handleComplete = async (id: string) => {
    try {
      await apiFetch(`/api/v1/follow-ups/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "COMPLETE" }),
      });
      await loadTasks();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to complete follow-up");
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    try {
      await apiFetch(`/api/v1/follow-ups/${rescheduleTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "RESCHEDULE",
          dueAt: new Date(nextDue).toISOString(),
          reason: rescheduleReason,
        }),
      });
      setRescheduleTarget(null);
      setRescheduleReason("");
      await loadTasks();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to reschedule follow-up");
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Follow-up Queue</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track callbacks across Overdue, Due Today, Upcoming, and Completed tasks. Rescheduling requires an auditable reason.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All"],
            ["overdue", "Overdue"],
            ["today", "Due Today"],
            ["upcoming", "Upcoming"],
            ["completed", "Completed"],
          ] as [Bucket, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setBucket(key)}
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium ${
              bucket === key
                ? "border-blue-600 bg-blue-50 text-blue-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} onRetry={loadTasks} />}

      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-white">
        {loading ? (
          <LoadingRows rows={5} />
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No follow-up tasks in this view"
              description="Follow-up callbacks scheduled after student or parent calls will appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="mobile-records follow-ups-records w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Due Time</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Assigned Agent</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((task) => {
                  const isOverdue =
                    task.status === "PENDING" && new Date(task.dueAt) < new Date();
                  return (
                    <tr key={task.id} className="hover:bg-slate-50">
                      <td data-label="Student" className="px-4 py-3">
                        <Link
                          href={`/leads/${task.lead.id}`}
                          className="font-semibold text-slate-900 hover:text-blue-700"
                        >
                          {task.lead.studentName}
                        </Link>
                        <div className="mono-code text-[11px] text-slate-500">
                          {task.lead.primaryPhoneDisplay} • {task.lead.course?.code ?? "—"}
                        </div>
                      </td>
                      <td data-label="Due · IST" className="px-4 py-3">
                        <div className={`font-medium ${isOverdue ? "text-red-700" : "text-slate-800"}`}>
                          {new Date(task.dueAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})}
                        </div>
                        {isOverdue && <Badge tone="danger">Overdue</Badge>}
                      </td>
                      <td data-label="Reason" className="px-4 py-3 text-slate-700">
                        {task.reason}
                        {task.rescheduleCount > 0 && (
                          <div className="text-[11px] text-slate-400">
                            Rescheduled {task.rescheduleCount}x
                          </div>
                        )}
                      </td>
                      <td data-label="Assigned to" className="px-4 py-3 text-slate-700">{task.assignedTo.name}</td>
                      <td data-label="Status" className="px-4 py-3">
                        <Badge tone={task.status === "COMPLETED" ? "success" : "warning"}>
                          {formatEnumLabel(task.status)}
                        </Badge>
                      </td>
                      <td data-label="Actions" className="px-4 py-3">
                        {task.status === "PENDING" && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleComplete(task.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                            >
                              <Check className="h-3 w-3" />
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleTarget(task);
                                setNextDue(formatIstDateTimeLocal(new Date(Date.now() + 24 * 3600_000)));
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reschedule
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {rescheduleTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <form
            onSubmit={handleReschedule}
            className="max-h-[86dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-xl"
          >
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">Reschedule Follow-up</h2>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">New Date & Time</label>
              <input
                type="datetime-local"
                required
                value={nextDue}
                onChange={(e) => setNextDue(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Reason *</label>
              <input
                required
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder="Parent requested evening call after 6 PM"
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-medium text-white"
              >
                Save New Time
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
