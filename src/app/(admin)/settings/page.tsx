"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface CourseRow {
  id: string;
  code: string;
  name: string;
  category: string;
}

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
  actor: { name: string; role: string } | null;
}

export default function SettingsPage() {
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [courseForm, setCourseForm] = useState({ code: "", name: "", category: "Coaching" });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, aRes] = await Promise.all([
        apiFetch<{ courses: CourseRow[] }>("/api/v1/courses"),
        apiFetch<{ logs: AuditRow[] }>("/api/v1/audit-logs"),
      ]);
      setCourses(cRes.courses);
      setLogs(aRes.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/v1/courses", {
        method: "POST",
        body: JSON.stringify(courseForm),
      });
      setCourseForm({ code: "", name: "", category: "Coaching" });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save course");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Platform Settings & Audit Logs</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage coaching courses, inspect telephony readiness, and review immutable security & CRM audit logs.
        </p>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadData} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Courses */}
        <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Configured Coaching Programmes</h2>
          <div className="mb-4 space-y-2">
            {courses.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <div>
                  <span className="mono-code font-semibold text-slate-900">{c.code}</span> —{" "}
                  <span className="text-slate-700">{c.name}</span>
                </div>
                <Badge tone="neutral">{c.category}</Badge>
              </div>
            ))}
          </div>

          <form onSubmit={handleSaveCourse} className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-4 sm:grid-cols-[140px_1fr_auto] dark:border-slate-800">
            <input
              required
              placeholder="Code (e.g. FDN)"
              value={courseForm.code}
              onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })}
              className="h-9 rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700"
            />
            <input
              required
              placeholder="Programme Name"
              value={courseForm.name}
              onChange={(e) => setCourseForm({ ...courseForm, name: e.target.value })}
              className="h-9 rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700"
            />
            <button
              type="submit"
              className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-semibold whitespace-nowrap text-white hover:bg-[var(--brand-primary-hover)]"
            >
              Save Course
            </button>
          </form>
        </div>

        {/* Telephony Readiness */}
        <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Indian Cloud Telephony Readiness</h2>
            <Badge tone="warning">Sandbox Mode Active</Badge>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Phase 1 uses the <code className="mono-code rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">SandboxTelephonyAdapter</code> so your team can test calling, separate dispositions, and webhooks without vendor credentials. To switch to live calling (Exotel / Ozonetel / Knowlarity):
          </p>
          <ol className="mt-3 list-inside list-decimal space-y-1.5 text-xs text-slate-700">
            <li>Complete business KYC (PAN, GST/incorporation, signatory ID) with chosen Indian vendor.</li>
            <li>Obtain a virtual DID number + Click-to-Call API key &amp; webhook signing secret.</li>
            <li>
              Point vendor call webhooks to{" "}
              <code className="mono-code rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                /api/v1/webhooks/telephony/[provider]
              </code>
              .
            </li>
            <li>
              Set{" "}
              <code className="mono-code rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                TELEPHONY_PROVIDER
              </code>{" "}
              and secrets in server environment variables (never in client code).
            </li>
          </ol>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Immutable Audit Logs (Latest 100)</h2>
        </div>
        {loading ? (
          <LoadingRows rows={5} />
        ) : logs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No audit events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {log.actor ? `${log.actor.name} (${log.actor.role})` : "System"}
                    </td>
                    <td className="mono-code px-4 py-2.5 text-slate-900">{log.action}</td>
                    <td className="px-4 py-2.5 text-slate-600">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
