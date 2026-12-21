"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, IndianRupee, RefreshCw, Upload, XCircle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { PAYMENT_STATUS_META } from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface PaymentItem {
  id: string;
  amountInr: number;
  paymentMethod: string;
  utrReference: string | null;
  receiptFileName: string | null;
  hasReceiptFile: boolean;
  status: "PENDING_TL" | "TL_VERIFIED" | "ADMIN_APPROVED" | "REJECTED";
  tlNote: string | null;
  adminNote: string | null;
  createdAt: string;
  lead: {
    id: string;
    leadCode: string;
    studentName: string;
    course: { code: string } | null;
    assignedTeam: { id: string; name: string } | null;
  };
  uploadedBy: { id: string; name: string; role: string };
  tlReviewedBy: { name: string } | null;
  adminReviewedBy: { name: string } | null;
}

interface PaymentsResponse {
  totals: {
    pendingTlCount: number;
    tlVerifiedCount: number;
    adminApprovedCount: number;
    rejectedCount: number;
    approvedAmountInr: number;
    pendingAmountInr: number;
  };
  items: PaymentItem[];
}

interface LeadChoice {
  admissionFormSubmittedAt?: string | null;
  id: string;
  leadCode: string;
  studentName: string;
  course: { code: string } | null;
}

export default function PaymentsPage() {
  const { showToast } = useUi();
  const [data, setData] = useState<PaymentsResponse | null>(null);
  const [leads, setLeads] = useState<LeadChoice[]>([]);
  const [actorRole, setActorRole] = useState("TELECALLER");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Upload form
  const [leadId, setLeadId] = useState("");
  const isApplication = Boolean(leads.find((l) => l.id === leadId)?.admissionFormSubmittedAt);
  const [amountInr, setAmountInr] = useState("2500");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [utrReference, setUtrReference] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : "";
      const [payRes, leadsRes, meRes] = await Promise.all([
        apiFetch<PaymentsResponse>(`/api/v1/payments${qs}`),
        apiFetch<{ items: LeadChoice[] }>("/api/v1/leads?pageSize=60"),
        apiFetch<{ user: { role: string } }>("/api/v1/auth/me"),
      ]);
      setData(payRes);
      const target=new URLSearchParams(location.search).get("leadId");
      if(target && !leadsRes.items.some(l=>l.id===target)){
        const detail=await apiFetch<{lead:LeadChoice}>("/api/v1/leads/"+encodeURIComponent(target));
        leadsRes.items.unshift(detail.lead);
      }
      setLeads(leadsRes.items);
      setActorRole(meRes.user.role);
      if (!leadId && leadsRes.items.length > 0) {
        setLeadId(target || leadsRes.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load payments");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, leadId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.set("leadId", leadId);
      fd.set("amountInr", amountInr);
      fd.set("paymentMethod", paymentMethod);
      if (utrReference.trim()) fd.set("utrReference", utrReference.trim());
      if (receiptFile) fd.set("receipt", receiptFile);

      await apiFetch("/api/v1/payments", { method: "POST", body: fd });
      showToast({
        title: `Uploaded ₹${Number(amountInr).toLocaleString("en-IN")} receipt for TL pre-check`,
        tone: "success",
      });
      setUtrReference("");
      setReceiptFile(null);
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Receipt upload failed",
        tone: "error",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleReview = async (id: string, action: "TL_VERIFY" | "ADMIN_APPROVE" | "REJECT") => {
    setBusyId(id);
    try {
      await apiFetch(`/api/v1/payments/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      showToast({
        title:
          action === "TL_VERIFY"
            ? "Pre-checked & sent to Admin Manager"
            : action === "ADMIN_APPROVE"
              ? "Approved & admission recorded"
              : "Receipt rejected",
        tone: action === "REJECT" ? "info" : "success",
      });
      await load();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Review failed",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const isAdmin = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";
  const isTl = actorRole === "SUPERVISOR" || isAdmin;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-emerald-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              ₹2,500 Token Fee Verification
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Two-step approval: Telecaller uploads screenshot → Team Lead pre-checks → Admin Manager approves admission.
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

      {/* Totals */}
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="crm-card border-l-4 border-l-amber-500 p-4">
            <div className="text-[11px] text-slate-500">Pending TL Pre-Check</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data.totals.pendingTlCount}</div>
          </div>
          <div className="crm-card border-l-4 border-l-blue-600 p-4">
            <div className="text-[11px] text-slate-500">Awaiting Admin Approval</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{data.totals.tlVerifiedCount}</div>
          </div>
          <div className="crm-card border-l-4 border-l-emerald-600 p-4">
            <div className="text-[11px] text-slate-500">Admin Approved Total</div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              ₹{data.totals.approvedAmountInr.toLocaleString("en-IN")}
            </div>
          </div>
          <div className="crm-card border-l-4 border-l-slate-400 p-4">
            <div className="text-[11px] text-slate-500">In Verification Pipeline</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">
              ₹{data.totals.pendingAmountInr.toLocaleString("en-IN")}
            </div>
          </div>
        </div>
      )}

      {/* Upload Receipt Form */}
      {actorRole !== "MARKETING" && actorRole !== "AUDITOR" && (
        <form onSubmit={handleUpload} className="crm-card space-y-3 p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Upload className="h-4 w-4 text-blue-600" />
            Upload Registration / Token Fee Receipt
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <select
              required
              value={leadId}
              onChange={(e) => { setLeadId(e.target.value); setAmountInr("2500"); }}
              aria-label="Select student lead"
              className="h-10 rounded-xl border border-slate-300 px-3 pr-8 text-xs font-medium lg:col-span-4 dark:border-slate-700"
            >
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.studentName} ({l.course?.code ?? "Gen"} · {l.leadCode})
                </option>
              ))}
            </select>

            <input
              type="number"
              required
              min={100}
              value={amountInr}
              readOnly={isApplication}
              onChange={(e) => setAmountInr(e.target.value)}
              placeholder="Amount ₹"
              className="h-10 rounded-xl border border-slate-300 px-3 text-xs font-semibold tabular-nums lg:col-span-2 dark:border-slate-700"
            />

            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              aria-label="Payment method"
              className="h-10 truncate whitespace-nowrap rounded-xl border border-slate-300 px-3 pr-8 text-xs font-medium lg:col-span-3 dark:border-slate-700"
            >
              <option value="UPI">UPI (PhonePe / GPay)</option>
              <option value="CASH">Cash at Centre</option>
              <option value="BANK_TRANSFER">IMPS / NEFT</option>
              <option value="CARD">Card / POS</option>
            </select>

            <input
              type="text"
              value={utrReference}
              onChange={(e) => setUtrReference(e.target.value)}
              placeholder="UTR / Receipt No."
              className="mono-code h-10 rounded-xl border border-slate-300 px-3 text-xs lg:col-span-3 dark:border-slate-700"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="file"
              required={isApplication}
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              className="text-xs text-slate-600 dark:text-slate-300"
            />
            <button
              type="submit"
              disabled={uploading || leads.length === 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Uploading…" : "Submit for TL Pre-Check"}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "", label: "All Receipts" },
          { key: "PENDING_TL", label: "Pending TL Check" },
          { key: "TL_VERIFIED", label: "Awaiting Admin" },
          { key: "ADMIN_APPROVED", label: "Approved" },
          { key: "REJECTED", label: "Rejected" },
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setStatusFilter(f.key)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              statusFilter === f.key
                ? "bg-slate-900 text-white dark:bg-blue-600"
                : "border border-[var(--border-default)] bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} onRetry={load} />}

      <div className="crm-card overflow-hidden">
        {loading || !data ? (
          <LoadingRows rows={5} />
        ) : data.items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No fee receipts recorded yet"
              description="Upload a ₹2,500 UPI screenshot or cash receipt above to start the TL → Admin verification workflow."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3">Amount & UTR</th>
                  <th className="px-3 py-3">Uploaded By</th>
                  <th className="px-3 py-3">Verification Status</th>
                  <th className="px-3 py-3">Proof</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {data.items.map((p) => {
                  const meta = PAYMENT_STATUS_META[p.status];
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <Link
                          href={`/leads/${p.lead.id}`}
                          className="font-semibold text-slate-900 hover:text-blue-600 dark:text-slate-100"
                        >
                          {p.lead.studentName}
                        </Link>
                        <div className="text-[11px] text-slate-500">
                          {p.lead.course?.code ?? "Gen"} · {p.lead.leadCode}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          ₹{p.amountInr.toLocaleString("en-IN")} ({p.paymentMethod})
                        </div>
                        <div className="mono-code text-[11px] text-slate-500">
                          UTR: {p.utrReference ?? "—"}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div>{p.uploadedBy.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(p.createdAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {p.tlReviewedBy && (
                          <div className="mt-1 text-[10px] text-slate-500">TL: {p.tlReviewedBy.name}</div>
                        )}
                        {p.adminReviewedBy && (
                          <div className="text-[10px] text-emerald-600">Admin: {p.adminReviewedBy.name}</div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {p.hasReceiptFile ? (
                          <a
                            href={`/api/v1/payments/${p.id}/receipt`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            View <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">No file</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          {isTl && p.status === "PENDING_TL" && (
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handleReview(p.id, "TL_VERIFY")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" /> TL Verify
                            </button>
                          )}
                          {isAdmin && p.status === "TL_VERIFIED" && (
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handleReview(p.id, "ADMIN_APPROVE")}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Approve
                            </button>
                          )}
                          {isTl && p.status !== "ADMIN_APPROVED" && p.status !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handleReview(p.id, "REJECT")}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:text-rose-300"
                            >
                              <XCircle className="h-3 w-3" /> Reject
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
