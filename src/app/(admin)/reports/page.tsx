"use client";
import {Revenue} from "@/components/Revenue";

import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  Building2,
  Clock,
  Download,
  FileSpreadsheet,
  IndianRupee,
  MapPin,
  RefreshCw,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { ROLE_LABELS, formatEnumLabel } from "@/lib/crm-constants";
import type { UserRole } from "@prisma/client";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface ReportSummary {
  reportDate: string;
  canExport: boolean;
  totalLeads: number;
  totalAdmissions: number;
  districtBreakdown: { district: string; total: number; interested: number; admitted: number }[];
  courseBreakdown: { course: string; total: number; free: number; paid: number; admitted: number }[];
  staffRows: {
    id: string;
    name: string;
    role: UserRole;
    teamName: string;
    availabilityStatus: string;
    firstSeenAt: string | null;
    callsToday: number;
    connectedToday: number;
    dailyCallTarget: number;
    onlineMinutes: number;
    breakMinutes: number;
    attendedVisits: number;
    approvedRegs: number;
    approvedFeeTotalInr: number;
    incentivePerVisitInr: number;
    incentivePerAdmissionInr: number;
    estimatedIncentiveInr: number;
  }[];
}

const EXPORT_CARDS = [
  { key: "leads", title: "All Student Leads", desc: "District, Mandal, Free/Paid, Exam Rank, Eligibility, Stage & Owner" },
  { key: "calls", title: "Call Logs & Notes", desc: "Connectivity, Interest, Duration, Objections & Agent Remarks" },
  { key: "payments", title: "₹2,500 Fee Ledger", desc: "UTR numbers, TL Pre-Check & Admin Approval audit" },
  { key: "visits", title: "Institute Visits", desc: "Booked vs Attended vs No-Show & Show-Up Tracker" },
  { key: "attendance", title: "Staff Attendance", desc: "Login activity, Online/Break minutes & daily call target" },
  { key: "incentives", title: "Incentive Statement", desc: "Attended visits + Approved ₹2,500 registrations payout" },
];

export default function ReportsPage() {
  const { showToast } = useUi();
  const [data, setData] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ReportSummary>("/api/v1/reports/summary");
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load reports");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDownload = (type: string, format: "xlsx" | "csv") => {
    showToast({
      title: `Preparing ${type.toUpperCase()} (${format.toUpperCase()}) download…`,
      description: "Logged in audit trail.",
      tone: "info",
    });
    window.location.href = `/api/v1/reports/export?type=${type}&format=${format}`;
  };

  if (loading && !data) {
    return (
      <div className="crm-card">
        <LoadingRows rows={6} />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorNotice message={error ?? "Unable to load reports"} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Reports, Attendance & Incentives
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            One-click Excel / CSV downloads (Super Admin & Admin Manager, audited) · Report Date: {data.reportDate} (IST)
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

      {data.canExport && <Revenue refresh={data}/>}
      {/* 1-Click Audited Exports */}
      {data.canExport && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {EXPORT_CARDS.map((card) => (
            <div key={card.key} className="crm-card flex flex-col justify-between gap-3 p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{card.title}</h2>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{card.desc}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(card.key, "xlsx")}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" /> Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(card.key, "csv")}
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  CSV
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Attendance & Incentive Estimator Table */}
      <div className="crm-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Today&apos;s Attendance & Incentive Estimator
            </h2>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Default rates: ₹50/attended visit · ₹250/approved ₹2,500 reg
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5">Staff Member</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">First Seen</th>
                <th className="px-3 py-2.5">Calls / Target</th>
                <th className="px-3 py-2.5">Online / Break</th>
                <th className="px-3 py-2.5">Visits</th>
                <th className="px-3 py-2.5">Credited enrolments</th>
                <th className="px-4 py-2.5 text-right">Est. Incentive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {data.staffRows.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{u.name}</div>
                    <div className="text-[10px] text-slate-500">
                      {ROLE_LABELS[u.role]} · {u.teamName}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge
                      tone={
                        u.availabilityStatus === "ONLINE"
                          ? "success"
                          : u.availabilityStatus === "ON_BREAK"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {formatEnumLabel(u.availabilityStatus)}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                    {u.firstSeenAt
                      ? new Date(u.firstSeenAt).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums font-semibold">
                    {u.callsToday} / {u.dailyCallTarget}
                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                      ({u.connectedToday} conn.)
                    </span>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-[11px]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-400" />
                      {u.onlineMinutes}m / {u.breakMinutes}m
                    </span>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{u.attendedVisits}</td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {u.approvedRegs}
                    {u.approvedFeeTotalInr > 0 && (
                      <span className="ml-1 text-[10px] text-emerald-600">
                        (₹{u.approvedFeeTotalInr.toLocaleString("en-IN")})
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                    <span className="inline-flex items-center justify-end gap-0.5">
                      <IndianRupee className="h-3 w-3" />
                      {u.estimatedIncentiveInr.toLocaleString("en-IN")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* District & Course Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="crm-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
            <MapPin className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              District-Wise Student Leads
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">District</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Interested / Visit</th>
                  <th className="px-4 py-2.5 text-right">Admitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {data.districtBreakdown.map((d) => (
                  <tr key={d.district}>
                    <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">{d.district}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.total}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-blue-600 dark:text-blue-400">
                      {d.interested}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {d.admitted}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="crm-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
            <Building2 className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Course-Wise Summary (Free vs Paid)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Course</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Free</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Admitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {data.courseBreakdown.map((c) => (
                  <tr key={c.course}>
                    <td className="px-4 py-2 font-semibold text-slate-900 dark:text-slate-100">{c.course}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.total}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                      {c.free}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-amber-600 dark:text-amber-400">
                      {c.paid}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-bold">{c.admitted}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
