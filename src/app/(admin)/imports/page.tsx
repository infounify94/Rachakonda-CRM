"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice } from "@/components/ui/StateNotice";

interface ColumnMapping {
  studentName?: string;
  guardianName?: string;
  primaryPhone: string;
  guardianPhone?: string;
  email?: string;
  courseCode?: string;
  examYear?: string;
  city?: string;
  district?: string;
  mandal?: string;
  villageTown?: string;
  schoolCollege?: string;
  preferredCollege?: string;
  educationLevel?: string;
  coachingType?: string;
  preferredLanguage?: string;
  notes?: string;
}

interface PreviewResponse {
  fileName: string;
  headers: string[];
  mapping: ColumnMapping;
  needsMapping?: boolean;
  counts: {
    totalRows: number;
    insertCount: number;
    mergeCount: number;
    duplicateInFileCount: number;
    invalidCount: number;
  };
  previewRows: {
    rowIndex: number;
    studentName: string;
    rawPhone: string;
    primaryPhoneE164: string | null;
    courseRaw: string | null;
    district?: string | null;
    coachingType?: string;
    status: "NEW" | "MERGE_EXISTING" | "DUPLICATE_IN_FILE" | "INVALID";
    error: string | null;
    existingLeadCode: string | null;
  }[];
}

interface BatchItem {
  id: string;
  fileName: string;
  campaignName: string | null;
  consentBasis: string;
  totalRows: number;
  insertedRows: number;
  mergedRows: number;
  invalidRows: number;
  createdAt: string;
  importedBy: { name: string };
}

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string; required?: boolean }[] = [
  { key: "primaryPhone", label: "Student Mobile Number", required: true },
  { key: "studentName", label: "Student Name" },
  { key: "courseCode", label: "Course / Exam (EAPCET, NEET, POLYCET)" },
  { key: "guardianName", label: "Parent / Guardian Name" },
  { key: "guardianPhone", label: "Parent / Alternate Phone" },
  { key: "district", label: "District" },
  { key: "mandal", label: "Mandal" },
  { key: "villageTown", label: "Village / Town" },
  { key: "schoolCollege", label: "School / Junior College" },
  { key: "preferredCollege", label: "Preferred College" },
  { key: "educationLevel", label: "Qualification (SSC / Inter)" },
  { key: "coachingType", label: "Free / Paid Coaching" },
  { key: "examYear", label: "Exam Year" },
  { key: "preferredLanguage", label: "Language" },
  { key: "email", label: "Email" },
  { key: "notes", label: "Notes / Remarks" },
];

export default function ImportsPage() {
  const { showToast } = useUi();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({ primaryPhone: "" });
  const [consentBasis, setConsentBasis] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [saving,setSaving] = useState(false);
  const [elapsed,setElapsed] = useState(0);
  useEffect(()=>{
    if(!saving) return;
    const timer = setInterval(()=>setElapsed(n=>n+1),1000);
    return ()=>clearInterval(timer);
  },[saving]);
  const [teamId,setTeamId] = useState("");
  const [teams,setTeams] = useState<{id:string;name:string;isActive:boolean}[]>([]);
  const [teamError,setTeamError] = useState(false);
  useEffect(()=>{
    apiFetch<{teams:typeof teams}>("/api/v1/teams").then(res=>setTeams(res.teams.filter(t=>t.isActive))).catch(()=>setTeamError(true));
  },[]);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commitSuccess, setCommitSuccess] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      const res = await apiFetch<{ batches: BatchItem[] }>("/api/v1/imports/batches");
      setBatches(res.batches);
    } catch {
      // ignore if restricted
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const runPreview = async (targetFile: File, customMapping?: ColumnMapping) => {
    setLoading(true);
    setError(null);
    setCommitSuccess(null);
    try {
      const fd = new FormData();
      fd.append("file", targetFile);
      if (customMapping) {
        fd.append("mapping", JSON.stringify(customMapping));
      }
      const res = await apiFetch<PreviewResponse>("/api/v1/imports/preview", {
        method: "POST",
        body: fd,
      });
      setPreview(res);
      setMapping(res.mapping);
      if (res.needsMapping) {
        showToast({
          title: "Select the Mobile Number column to validate rows",
          tone: "info",
        });
      }
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : "Failed to preview spreadsheet");
    } finally {
      setSaving(false);
      setLoading(false);
    }
  };

  const handleFileSelected = (selected: File | null) => {
    if (loading) return;
    setFile(selected);
    setPreview(null);
    setError(null);
    setCommitSuccess(null);
    if (selected) {
      void runPreview(selected);
    }
  };

  const handleCommit = async () => {
    if (loading || !file || !preview) return;
    if (!mapping.primaryPhone) {
      setError("Please select the Student Mobile Number column before committing.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mapping", JSON.stringify(mapping));
      fd.append("consentBasis", consentBasis);
      fd.append("campaignName", campaignName);
      if(teamId) fd.append("teamId", teamId);
      setElapsed(0);
      setSaving(true);

      const res = await apiFetch<{ batch: BatchItem; assignedRows: number }>("/api/v1/imports/commit", {
        method: "POST",
        body: fd,
      });
      const msg = `Imported ${res.batch.insertedRows} new leads into reserve, ${res.batch.mergedRows} merged, ${res.batch.invalidRows} invalid skipped.`;
      setCommitSuccess(msg);
      showToast({ title: "Data upload completed", description: msg, tone: "success" });
      setPreview(null);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      loadBatches();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to commit import");
    } finally {
      setSaving(false);
      setLoading(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = [
      "Student Name,Mobile Number,Parent Name,Parent Mobile,Course,Exam Year,District,Mandal,Village/Town,School/College,Preferred College,Qualification,Free/Paid,Language,Email,Notes",
      "Kiran Kumar,9876543210,Suresh Rao,9876543211,EAPCET,2027,Karimnagar,Jagtial,Jagtial Town,Sri Chaitanya Jr College,JNTU Hyderabad,Intermediate 2nd Year,Free,Telugu,kiran@example.com,Asked for morning batch",
      "Swathi Reddy,9848012345,Lakshmi Devi,9848012346,POLYCET,2027,Warangal,Hanamkonda,Kazipet,ZP High School,Govt Polytechnic,SSC / 10th,Free,Telugu,,Parent requested callback",
      "Pranav Sharma,9988776655,Ramesh Sharma,9988776656,NEET,2027,Hyderabad,Kukatpally,KPHB,Narayana Jr College,Osmania Medical,Intermediate 2nd Year,Paid,English,pranav@example.com,Interested in hostel",
    ].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rachakonda_leads_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Bulk Lead Upload (CSV / TSV / XLSX)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Preview your file, confirm the mapped columns and save students to the reserve. No automatic distribution.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" />
          Sample CSV Template
        </button>
      </div>

      {error && <ErrorNotice message={error} />}

      {commitSuccess && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{commitSuccess} <a className="underline" href="/leads?pipeline=reserve">View reserve</a></span>
        </div>
      )}

      {/* Drag & Drop Upload Box */}
      <div className="crm-card space-y-5 p-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            if (dropped) handleFileSelected(dropped);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
            dragOver
              ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
              : "border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-900/50"
          }`}
        >
          <Upload className="h-8 w-8 text-blue-600 dark:text-blue-400" />
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {file ? file.name : "Drag & drop your Excel (.xlsx) or CSV file here"}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {file
              ? `${(file.size / 1024).toFixed(1)} KB · ${saving ? `Saving in batches of 500 · ${elapsed}s · Keep this tab open` : loading ? "Reading spreadsheet…" : "Ready"}`
              : "Supports .xlsx, .csv, .tsv (max 30 MB). Legacy .xls files: please Save As .xlsx first."}
          </p>
          <input
            ref={fileInputRef}
            disabled={loading}
            type="file"
            accept=".csv,.tsv,.txt,.xlsx"
            onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
            className="mt-4 block max-w-xs text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-blue-700 dark:text-slate-300"
          />
        </div>

        {/* Column Mapping & Preview */}
        {preview && (
          <div className="space-y-5 border-t border-[var(--border-default)] pt-5">
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  1. Verify Column Mapping
                </h2>
                <button
                  type="button"
                  disabled={loading || !file}
                  onClick={() => file && runPreview(file, mapping)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  Re-validate Mapping
                </button>
              </div>
              {(!mapping.primaryPhone || preview.needsMapping) && (
                <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  Could not auto-detect the Mobile Number column. Please select it below and click Re-validate Mapping.
                </div>
              )}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {MAPPING_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      {field.label} {field.required && <span className="text-rose-600">*</span>}
                    </label>
                    <select
                      value={mapping[field.key] ?? ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value || undefined,
                        }))
                      }
                      className={`h-9 w-full rounded-lg border px-2.5 pr-8 text-xs ${
                        field.required && !mapping.primaryPhone
                          ? "border-rose-500"
                          : "border-slate-300 dark:border-slate-700"
                      }`}
                    >
                      <option value="">{field.required ? "— Select Phone Column —" : "— Skip —"}</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <StatPill label="Total Rows" value={preview.counts.totalRows} />
              <StatPill label="New Leads" value={preview.counts.insertCount} tone="success" />
              <StatPill label="Merge Existing" value={preview.counts.mergeCount} tone="info" />
              <StatPill label="Duplicate in File" value={preview.counts.duplicateInFileCount} tone="warning" />
              <StatPill label="Invalid Phone" value={preview.counts.invalidCount} tone="danger" />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Permitted Source / Consent Basis *
                </label>
                <input
                  required
                  placeholder="Enter the actual source and basis for contacting students"
                  maxLength={255}
                  value={consentBasis}
                  onChange={(e) => setConsentBasis(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Campaign Name (Optional)
                </label>
                <input
                  maxLength={120}
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g., POLYCET-2027-Hyd-Drive"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <label className="grid gap-2 text-sm font-semibold">Team for new students
              <select className="h-10 rounded-lg border px-3" value={teamId} onChange={e=>setTeamId(e.target.value)}>
                <option value="">Organisation-wide</option>
                {teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {teamError && <p role="alert">Teams could not load. Reload before importing for a specific team.</p>}
            <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">New students stay in the reserve. {teamId ? "The team lead or admin can release batches." : "An admin can release batches from this shared reserve."} Callers can request 10 or 20 at a time.</p>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-default)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Student</th>
                    <th className="px-3 py-2">Raw Phone</th>
                    <th className="px-3 py-2">Normalized (+91)</th>
                    <th className="px-3 py-2">Course</th>
                    <th className="px-3 py-2">District</th>
                    <th className="px-3 py-2">Import Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {preview.previewRows.map((r) => (
                    <tr key={r.rowIndex}>
                      <td className="px-3 py-2 tabular-nums text-slate-500">{r.rowIndex}</td>
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {r.studentName}
                      </td>
                      <td className="mono-code px-3 py-2 text-slate-600 dark:text-slate-400">
                        {r.rawPhone || "—"}
                      </td>
                      <td className="mono-code px-3 py-2 text-slate-800 dark:text-slate-200">
                        {r.primaryPhoneE164 ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{r.courseRaw ?? "—"}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{r.district ?? "—"}</td>
                      <td className="px-3 py-2">
                        {r.status === "NEW" && <Badge tone="success">Insert New</Badge>}
                        {r.status === "MERGE_EXISTING" && (
                          <Badge tone="info">Merge ({r.existingLeadCode})</Badge>
                        )}
                        {r.status === "DUPLICATE_IN_FILE" && (
                          <Badge tone="warning">Duplicate in File</Badge>
                        )}
                        {r.status === "INVALID" && (
                          <Badge tone="danger">{r.error ?? "Invalid"}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Showing first {preview.previewRows.length} of {preview.counts.totalRows} rows.
              </p>
              <button
                type="button"
                disabled={
                  loading ||
                  JSON.stringify(mapping) !== JSON.stringify(preview.mapping) ||
                  !consentBasis.trim() ||
                  !mapping.primaryPhone ||
                  (preview.counts.insertCount === 0 && preview.counts.mergeCount === 0)
                }
                onClick={handleCommit}
                className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? `Saving · ${elapsed}s` : loading ? "Checking rows…" : !consentBasis.trim() ? "Enter source above to save" : JSON.stringify(mapping) !== JSON.stringify(preview.mapping) ? "Refresh preview after mapping" : `Save ${preview.counts.insertCount + preview.counts.mergeCount} valid rows`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Past Import Batches */}
      <div className="crm-card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
          <FileSpreadsheet className="h-4 w-4 text-slate-500" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Recent Import Batches</h2>
        </div>
        {batches.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            No CSV/XLSX imports recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">File</th>
                  <th className="px-4 py-2.5">Consent Basis</th>
                  <th className="px-4 py-2.5">Inserted</th>
                  <th className="px-4 py-2.5">Merged</th>
                  <th className="px-4 py-2.5">Invalid</th>
                  <th className="px-4 py-2.5">Imported By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {b.fileName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{b.consentBasis}</td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {b.insertedRows}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                      {b.mergedRows}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      {b.invalidRows}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {b.importedBy.name}
                    </td>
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

function StatPill({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "success" | "info" | "warning" | "danger";
}) {
  return (
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5">
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-0.5 flex items-center gap-2">
        <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</span>
        {tone !== "neutral" && <Badge tone={tone}>{tone}</Badge>}
      </div>
    </div>
  );
}
