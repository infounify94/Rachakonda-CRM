"use client";
import { Reclaim } from "@/components/Reclaim";
import { HandoverButton } from "@/components/HandoverModal";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, CheckCircle2, Flag, GitBranch, MapPin, PhoneMissed, Trash2, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { formatEnumLabel } from "@/lib/crm-constants";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface LeadRow {
  id: string;
  leadCode: string;
  studentName: string;
  district?: string | null;
  preferredLanguage: string;
  stage: string;
  latestConnectivity?: string | null;
  totalCallAttempts?: number;
  isDnc: boolean;
  customFields?: Record<string, unknown> | null;
  course: { code: string } | null;
  assignedAgent: { id: string; name: string } | null;
}

interface DistrictSummary {
  district: string;
  rawVariants: string[];
  total: number;
  unassigned: number;
  assigned: number;
  flaggedForDeletion: number;
  hasExtraFields: number;
}

interface TeamOption {
  id: string;
  name: string;
}

interface AgentOption {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  maxActiveLeads: number;
  teamMemberships: {team: {id: string; name: string; isActive: boolean}}[];
  _count: { assignedLeads: number };
}

interface LeadRequestRow {
  id: string;
  requestedCount: number;
  pendingAtRequest: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string | null;
  assignedCount: number;
  createdAt: string;
  agent: { id: string; name: string; email: string; preferredLanguages: string[] };
}

export default function AssignmentsPage() {
  const [handoff,setHandoff] = useState(false);
  const [pool,setPool] = useState("unassigned");
  const [page,setPage] = useState(1);
  const [pages,setPages] = useState(1);
  const [total,setTotal] = useState(0);
  const [teamId,setTeamId] = useState("");
  const [district,setDistrict] = useState("");
  const [flaggedOnly,setFlaggedOnly] = useState(false);
  const [districts,setDistricts] = useState<DistrictSummary[]>([]);
  const [teams,setTeams] = useState<TeamOption[]>([]);
  const [actorRole,setActorRole] = useState("SUPERVISOR");
  const [preview,setPreview] = useState<{rows: {id:string;name:string;count:number}[]; skipped: string[]}|null>(null);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [requests, setRequests] = useState<LeadRequestRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<"ROUND_ROBIN" | "LANGUAGE_BASED" | "WORKLOAD_BASED" | "MANUAL">(
    "ROUND_ROBIN",
  );
  const [targetAgentId, setTargetAgentId] = useState("");
  const [reason, setReason] = useState("Daily allocation batch");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [backlog, setBacklog] = useState<{ assignedBacklogCount: number; unassignedBacklogCount: number } | null>(null);
  const [backlogTargetTeamId, setBacklogTargetTeamId] = useState("");

  const eligible = agents.filter(a => a.isActive && (!teamId || a.teamMemberships.some(m => m.team.id === teamId)));
  const isAdmin = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";
  const generation = React.useRef(0);
  const previewRef = React.useRef<HTMLDivElement | null>(null);
  const loadData = useCallback(async () => {
    const current = ++generation.current;
    setSelectedIds([]);
    setPreview(null);
    setLeads([]);
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ pageSize: "100", page: String(page), assignmentPool: pool });
      if (teamId) qs.set("poolTeam", teamId);
      if (district) qs.set("district", district);
      if (flaggedOnly) qs.set("flaggedForDeletion", "true");
      const [leadsRes, usersRes, reqRes, distRes, teamsRes, meRes, backlogRes] = await Promise.all([
        apiFetch<{ items: LeadRow[]; total: number; totalPages: number }>(`/api/v1/leads?${qs.toString()}`),
        apiFetch<{ users: AgentOption[] }>("/api/v1/users"),
        apiFetch<{ requests: LeadRequestRow[] }>("/api/v1/lead-requests"),
        apiFetch<{ districts: DistrictSummary[] }>("/api/v1/leads/districts"),
        apiFetch<{ teams: TeamOption[] }>("/api/v1/teams"),
        apiFetch<{ user: { role: string } }>("/api/v1/auth/me"),
        apiFetch<{ assignedBacklogCount: number; unassignedBacklogCount: number }>("/api/v1/assignments/release-backlog").catch(() => null),
      ]);
      if (current !== generation.current) return;
      setPages(leadsRes.totalPages);
      setTotal(leadsRes.total);
      if(page > leadsRes.totalPages) setPage(leadsRes.totalPages);
      setLeads(leadsRes.items.filter((l) => !l.isDnc));
      setAgents(
        usersRes.users.filter(
          (u) => (u.role === "TELECALLER" || u.role === "SUPERVISOR" || u.role === "COUNSELLOR"),
        ),
      );
      setRequests(reqRes.requests);
      setDistricts(distRes.districts);
      setTeams(teamsRes.teams);
      setActorRole(meRes.user.role);
      setBacklog(backlogRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assignment pool");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [page, pool, teamId, district, flaggedOnly]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const selectUnassigned = () => {
    setSelectedIds(selectedIds.length === leads.length ? [] : leads.map(l => l.id));
  };

  const executeAssign = async (dryRun: boolean) => {
    if (selectedIds.length === 0) return;
    const priorityHandoff=handoff && (actorRole==="SUPER_ADMIN" || actorRole==="SUPERVISOR") && pool==="owned" && mode==="MANUAL";
    if(priorityHandoff && !dryRun && !window.confirm("Transfer this student and pending callbacks to the selected caller? The previous caller will lose access. Historical credit stays unchanged.")) return;
    if (mode === "MANUAL" && !targetAgentId) {
      setError("Choose a telecaller to assign the selected students to.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setResultMsg(null);
    try {
      const res = await apiFetch<{
        assigned: { leadId: string; agentId: string; agentName: string }[];
        skipped: { leadId: string; reason: string }[];
      }>("/api/v1/assignments", {
        method: "POST",
        body: JSON.stringify({
          dryRun,
          priorityHandoff,
          teamId: teamId || undefined,
          pool,
          leadIds: selectedIds,
          mode,
          targetAgentId: mode === "MANUAL" ? targetAgentId : null,
          reason: reason.trim() || "Daily allocation batch",
        }),
      });
      if (dryRun) {
        const rows = new Map<string, { id: string; name: string; count: number }>();
        for (const item of res.assigned) {
          const row = rows.get(item.agentId) ?? { id: item.agentId, name: item.agentName, count: 0 };
          row.count++;
          rows.set(item.agentId, row);
        }
        setPreview({ rows: [...rows.values()], skipped: res.skipped.map((item) => item.reason) });
        requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
        return;
      }
      const breakdown = new Map<string, number>();
      for (const item of res.assigned) {
        breakdown.set(item.agentName, (breakdown.get(item.agentName) ?? 0) + 1);
      }
      const summary = [...breakdown.entries()].map(([n, c]) => `${n}: ${c}`).join(", ");
      setResultMsg(
        res.assigned.length > 0
          ? `Assigned ${res.assigned.length} student(s)${summary ? ` (${summary})` : ""}${res.skipped.length ? `; skipped ${res.skipped.length}.` : "."}`
          : `No students assigned; skipped ${res.skipped.length}${res.skipped[0] ? ` (${res.skipped[0].reason})` : ""}.`,
      );
      setPreview(null);
      setSelectedIds([]);
      setHandoff(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to assign leads");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeAssign(false);
  };

  const assignTargetValue = mode === "MANUAL" ? `agent:${targetAgentId}` : mode;
  const handleAssignTargetChange = (val: string) => {
    setPreview(null);
    if (val.startsWith("agent:")) {
      setMode("MANUAL");
      setTargetAgentId(val.slice(6));
    } else {
      setMode(val as "ROUND_ROBIN" | "LANGUAGE_BASED" | "WORKLOAD_BASED");
      setTargetAgentId("");
    }
  };

  const handleFlagDelete = async () => {
    const reasonText = window.prompt(
      `Reason for marking ${selectedIds.length} student(s) for deletion:`,
      "Duplicate / invalid / blank row",
    );
    if (!reasonText) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ updatedCount: number }>("/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({ action: "FLAG_DELETE", leadIds: selectedIds, reason: reasonText }),
      });
      setResultMsg(`Flagged ${res.updatedCount} row(s) for Admin deletion review.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not flag rows");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnflagDelete = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ updatedCount: number }>("/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({ action: "UNFLAG_DELETE", leadIds: selectedIds }),
      });
      setResultMsg(`Cleared deletion flag on ${res.updatedCount} row(s).`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not clear flags");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePermanentDelete = async () => {
    if (
      !window.confirm(
        `Permanently delete ${selectedIds.length} selected row(s)? Admitted students and rows with receipts are protected.`,
      )
    ) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ deletedCount: number; skippedCount?: number }>("/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "DELETE",
          leadIds: selectedIds,
          reason: "Admin deleted bad/duplicate rows",
        }),
      });
      setResultMsg(
        `Deleted ${res.deletedCount} row(s)${res.skippedCount ? ` (${res.skippedCount} protected/skipped)` : ""}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewRequest = async (id: string, action: "APPROVE" | "REJECT") => {
    setSubmitting(true);
    setError(null);
    setResultMsg(null);
    try {
      const res = await apiFetch<{ assignedCount?: number }>(`/api/v1/lead-requests/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      setResultMsg(
        action === "APPROVE"
          ? `Approved request and allocated ${res.assignedCount ?? 0} available lead(s).`
          : "Lead request rejected.",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to review request");
    } finally {
      setSubmitting(false);
    }
  };

      const handleReleaseBacklog = async () => {
    if (!backlog || backlog.assignedBacklogCount <= 0) return;
    const destLabel = backlogTargetTeamId
      ? teams.find((t) => t.id === backlogTargetTeamId)?.name ?? "selected team"
      : "shared Retry Backlog (any team)";
    if (
      !window.confirm(
        `Release up to 100 not-connected leads from callers into ${destLabel}? Call history stays intact.`,
      )
    ) {
      return;
    }
    setSubmitting(true);
    setError(null);
    setResultMsg(null);
    try {
      const res = await apiFetch<{ releasedCount: number }>("/api/v1/assignments/release-backlog", {
        method: "POST",
        body: JSON.stringify({
          sourceTeamId: teamId || null,
          targetTeamId: backlogTargetTeamId || null,
          limit: 100,
          reason: `Released not-connected backlog to ${destLabel}`,
        }),
      });
      setResultMsg(
        res.releasedCount > 0
          ? `Released ${res.releasedCount} not-connected student(s) to ${destLabel}.`
          : "No eligible not-connected leads to release (warm follow-ups & invalid numbers are kept safe).",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not release retry backlog");
    } finally {
      setSubmitting(false);
    }
  };

  const pendingRequests = requests.filter((r) => r.status === "PENDING");

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Assign students (District-wise)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pick a district below to view unassigned students, assign batches to your team, mark bad rows for deletion, or (Admin) permanently delete flagged rows.
        </p>
      </div>

      {districts.length > 0 && (
        <div className="crm-card p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <MapPin className="h-4 w-4 text-blue-600" />
              District-Wise Unassigned Pool
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {district && (
                <button
                  type="button"
                  onClick={() => { setDistrict(""); setPage(1); }}
                  className="font-medium text-blue-700 hover:underline"
                >
                  Clear district ({district})
                </button>
              )}
              <button
                type="button"
                onClick={() => { setFlaggedOnly((v) => !v); setPage(1); }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  flaggedOnly
                    ? "border-rose-400 bg-rose-50 text-rose-800"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Flag className="h-3 w-3" />
                Flagged for Deletion ({districts.reduce((s, d) => s + d.flaggedForDeletion, 0)})
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 max-h-44 overflow-y-auto pr-1">
            {districts.slice(0, 45).map((d) => {
              const active = district === d.district;
              return (
                <button
                  key={d.district}
                  type="button"
                  onClick={() => { setDistrict(active ? "" : d.district); setFlaggedOnly(false); setPage(1); }}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-800 hover:border-blue-300 hover:bg-blue-50"
                  }`}
                  title={d.rawVariants.length > 1 ? `Combined variants: ${d.rawVariants.join(", ")}` : d.district}
                >
                  <span className="font-semibold">{d.district}</span>{" "}
                  <span className={active ? "text-blue-100" : "text-slate-500"}>
                    · {d.unassigned.toLocaleString("en-IN")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && <ErrorNotice message={error} onRetry={loadData} />}

      {resultMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}

      <details className="crm-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Absent caller · Reclaim Untouched / Priority Handover</summary>
        <p className="mt-2 text-xs text-slate-500">
          Use <strong>Reclaim Untouched</strong> to return only uncalled leads, or <strong>Priority Handover</strong> to reassign warm/interested leads, overdue callbacks, and retries to active teammates.
        </p>
        <div className="mt-2 divide-y">
          {agents.filter(a=>a.role==="TELECALLER" || a.role==="COUNSELLOR").map(a=>(
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="font-medium">{a.name}</span>
              <div className="flex flex-wrap items-center gap-2">
                <HandoverButton agentId={a.id} agentName={a.name} teammates={agents} onDone={loadData} label="Priority Handover" compact />
                <Reclaim id={a.id} name={a.name} done={loadData}/>
              </div>
            </div>
          ))}
        </div>
      </details>

      {backlog && (backlog.assignedBacklogCount > 0 || backlog.unassignedBacklogCount > 0) && (
        <div className="crm-card flex flex-wrap items-center justify-between gap-3 border-orange-300/70 bg-orange-50/40 p-4 text-xs dark:border-orange-800/60 dark:bg-orange-950/20">
          <div className="flex items-start gap-2.5">
            <PhoneMissed className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
            <div>
              <div className="font-semibold text-orange-950 dark:text-orange-200">
                Not-Connected Retry Backlog
              </div>
              <p className="mt-0.5 text-orange-900/80 dark:text-orange-200/80">
                {backlog.assignedBacklogCount.toLocaleString("en-IN")} currently with callers ·{" "}
                {backlog.unassignedBacklogCount.toLocaleString("en-IN")} waiting in shared Retry Backlog (call history preserved; invalid numbers &amp; warm callbacks skipped).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/leads?pipeline=not_connected"
              className="inline-flex h-8 items-center rounded-lg border border-orange-300 bg-white px-3 font-semibold text-orange-800 hover:bg-orange-50 dark:border-orange-700 dark:bg-slate-900 dark:text-orange-200"
            >
              View Not-Connected
            </Link>
            <select
              aria-label="Destination for released retry backlog"
              value={backlogTargetTeamId}
              onChange={(e) => setBacklogTargetTeamId(e.target.value)}
              className="h-8 rounded-lg border border-orange-300 bg-white px-2.5 text-xs dark:border-orange-700 dark:bg-slate-900"
            >
              <option value="">Release to Shared Pool (Any Team)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  Move to {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={submitting || backlog.assignedBacklogCount === 0}
              onClick={() => void handleReleaseBacklog()}
              className="inline-flex h-8 items-center rounded-lg bg-orange-600 px-3 font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              Release for Retry
            </button>
          </div>
        </div>
      )}
      {/* Pending Agent Lead Requests */}
      {pendingRequests.length > 0 && (
        <div className="crm-card overflow-hidden border-amber-300 dark:border-amber-700/60">
          <div className="border-b border-amber-200 bg-amber-50/70 px-5 py-3.5 dark:border-amber-800/60 dark:bg-amber-950/30">
            <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
              Pending Agent Lead Requests ({pendingRequests.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {req.agent.name} requested {req.requestedCount} leads
                  </div>
                  <div className="text-slate-500">
                    Untouched at request: {req.pendingAtRequest} · Languages:{" "}
                    {req.agent.preferredLanguages.join(", ")} · {req.reason}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReviewRequest(req.id, "APPROVE")}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve & Assign
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReviewRequest(req.id, "REJECT")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleAssign} onChange={() => setPreview(null)} className="crm-card p-4">
        <fieldset disabled={submitting} className="flex min-w-0 flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium">Student list
          <select value={pool} onChange={e=>{setPool(e.target.value);setPage(1)}} className="h-10 rounded-lg border px-3">
            <option value="unassigned">Unassigned</option><option value="owned">Reassign existing</option>
          </select>
        </label>
        <label className="grid max-w-full gap-1 text-xs font-medium">Receiving team
          <select value={teamId} onChange={e=>{setTeamId(e.target.value);setTargetAgentId("");setPage(1)}} className="h-10 min-w-0 rounded-lg border px-3">
            <option value="">All eligible teams</option>
            {teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Assignment Mode</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
          >
            <option value="ROUND_ROBIN">Round Robin (Active Telecallers)</option>
            <option value="LANGUAGE_BASED">Preferred Language Match</option>
            <option value="WORKLOAD_BASED">Lowest Active Workload</option>
            <option value="MANUAL">Manual (Single Agent)</option>
          </select>
        </div>

        {mode === "MANUAL" && (
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Target Agent</label>
            <select
              required
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
            >
              <option value="">Choose agent...</option>
              {eligible.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a._count.assignedLeads}/{a.maxActiveLeads})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="min-w-[200px] flex-1">
          {(actorRole==="SUPER_ADMIN" || actorRole==="SUPERVISOR") && pool==="owned" && mode==="MANUAL" && <label className="mb-2 flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={handoff} onChange={e=>{setHandoff(e.target.checked);setReason("");}}/>
            Transfer one protected student with callbacks
          </label>}
          <label className="mb-1 block text-xs font-medium text-slate-700">Audit Reason</label>
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
          />
        </div>

        {pool==="unassigned" && [10,20,50,100].map(n=><button key={n} type="button" disabled={loading || leads.length<n}
          className="h-9 rounded-lg border border-blue-300 px-3 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40"
          onClick={()=>{setPreview(null);setSelectedIds(leads.slice(0,n).map(l=>l.id))}}>Select {n}</button>)}
        <button
          type="button"
          onClick={() => {setPreview(null);selectUnassigned()}}
          className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {selectedIds.length && selectedIds.length === leads.length ? "Clear page" : "Select page"}
        </button>

        <button
          type="button"
          disabled={loading || submitting || selectedIds.length === 0 || (mode === "MANUAL" && !targetAgentId)}
          onClick={() => void executeAssign(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Preview split
        </button>

        <button
          type="submit"
          disabled={loading || submitting || selectedIds.length === 0 || (mode === "MANUAL" && !targetAgentId)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
        >
          <GitBranch className="h-3.5 w-3.5" />
          Assign Now ({selectedIds.length})
        </button>
        </fieldset>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          {mode === "ROUND_ROBIN" ? "Round robin takes turns. With 30 new students and 3 available callers in one team, each gets 10. Full callers are skipped." :
           mode === "LANGUAGE_BASED" ? "Prefer callers who speak the student’s language. If none are available, use another eligible caller." :
           mode === "WORKLOAD_BASED" ? "Give each student to the caller with the fewest open leads." : "Send these students to one caller within their lead limit."}
          {" "}Unassigned students reserved for a team stay within that team.
        </p>
        {preview && <div ref={previewRef} role="status" className="mt-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
          <strong>Proposed split · No changes saved</strong>
          <div className="my-2 flex flex-wrap gap-2">{preview.rows.map(r=><span key={r.id} className="rounded-lg bg-white px-3 py-2">{r.name} · <b>{r.count}</b></span>)}</div>
          {!!preview.skipped.length && <p>{preview.skipped.length} skipped. {[...new Set(preview.skipped)].join(" ")}</p>}
          <p className="text-xs">The CRM rechecks availability at confirmation. The final split may change.</p>
        </div>}
      </form>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="mr-auto">{total.toLocaleString("en-IN")} students · Page {page} of {pages}{district ? ` · ${district}` : ""}{flaggedOnly ? " · Flagged" : ""}</span>
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {!flaggedOnly ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFlagDelete()}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Flag className="h-3.5 w-3.5" />
                Mark for Deletion ({selectedIds.length})
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleUnflagDelete()}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Clear Flag ({selectedIds.length})
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handlePermanentDelete()}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete ({selectedIds.length})
              </button>
            )}
          </div>
        )}
        <button disabled={loading||submitting||page===1} className="disabled:opacity-40" onClick={()=>setPage(page-1)}>Previous</button>
        <button disabled={loading||submitting||page>=pages} className="disabled:opacity-40" onClick={()=>setPage(page+1)}>Next</button>
      </div>

      <div className="crm-card overflow-hidden">
        {loading ? (
          <LoadingRows rows={6} />
        ) : leads.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No eligible leads to assign"
              description="Import or add leads first. Suppressed DNC leads are automatically excluded."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="mobile-records assignments-records w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Pick</th>
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">District</th>
                  <th className="px-4 py-3">Course & Language</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Current Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td data-label="Select" className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        disabled={submitting} aria-label={lead.studentName} onChange={() => {setPreview(null);toggleSelect(lead.id)}}
                      />
                    </td>
                    <td data-label="Student" className="px-4 py-2.5 font-medium text-slate-900">
                      {lead.studentName}
                      {Boolean(lead.customFields && (lead.customFields as Record<string, unknown>).deletionFlag) && (
                        <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                          Flagged Delete
                        </span>
                      )}
                    </td>
                    <td data-label="District" className="px-4 py-2.5 text-slate-600">
                      {lead.district || "—"}
                    </td>
                    <td data-label="Course" className="px-4 py-2.5 text-slate-600">
                      {lead.course?.code ?? "—"} · {lead.preferredLanguage}
                    </td>
                    <td data-label="Stage" className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone="neutral">{formatEnumLabel(lead.stage)}</Badge>
                        {lead.latestConnectivity && lead.latestConnectivity !== "CONNECTED" && (
                          <Badge tone="warning">Retry ({formatEnumLabel(lead.latestConnectivity)})</Badge>
                        )}
                      </div>
                    </td>
                    <td data-label="Owner" className="px-4 py-2.5 text-slate-700">
                      {lead.assignedAgent?.name ?? <Badge tone="warning">Unassigned</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Sticky Bottom Action Bar (always visible whenever rows are selected) */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Selected students actions"
          className="assignment-actions sticky bottom-20 z-20 rounded-2xl border border-slate-700/80 bg-slate-950/95 px-4 py-3 text-white shadow-2xl backdrop-blur-md lg:bottom-4"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center rounded-full bg-blue-600 px-3 py-1 text-xs font-bold tabular-nums text-white">
                {selectedIds.length} selected
              </span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <span className="hidden sm:inline">Assign to</span>
                <select
                  aria-label="Assign selected students to"
                  disabled={submitting}
                  value={assignTargetValue}
                  onChange={(e) => handleAssignTargetChange(e.target.value)}
                  className="h-9 max-w-[230px] rounded-lg border border-slate-600 bg-slate-900 px-2.5 text-xs font-semibold text-white focus:border-blue-400 focus:outline-none"
                >
                  <optgroup label="Auto-distribute">
                    <option value="ROUND_ROBIN">Round Robin (Active Team)</option>
                    <option value="LANGUAGE_BASED">Preferred Language Match</option>
                    <option value="WORKLOAD_BASED">Lowest Active Workload</option>
                  </optgroup>
                  {eligible.length > 0 && (
                    <optgroup label="Specific Telecaller">
                      {eligible.map((a) => (
                        <option key={a.id} value={`agent:${a.id}`}>
                          {a.name} ({a._count.assignedLeads}/{a.maxActiveLeads})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting || (mode === "MANUAL" && !targetAgentId)}
                onClick={() => void executeAssign(true)}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              >
                Preview Split
              </button>
              <button
                type="button"
                disabled={submitting || (mode === "MANUAL" && !targetAgentId)}
                onClick={() => void executeAssign(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50"
              >
                <GitBranch className="h-3.5 w-3.5" />
                {submitting ? "Assigning..." : `Assign Now (${selectedIds.length})`}
              </button>
              {!flaggedOnly ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleFlagDelete()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Mark Delete
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUnflagDelete()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  Clear Flag
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePermanentDelete()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setPreview(null);
                  setSelectedIds([]);
                }}
                aria-label="Clear selection"
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
