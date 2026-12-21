"use client";
import {Reclaim} from "@/components/Reclaim";

import React, { useCallback, useEffect, useState } from "react";
import { Check, CheckCircle2, GitBranch, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { Badge } from "@/components/ui/Badge";
import { formatEnumLabel } from "@/lib/crm-constants";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface LeadRow {
  id: string;
  leadCode: string;
  studentName: string;
  preferredLanguage: string;
  stage: string;
  isDnc: boolean;
  course: { code: string } | null;
  assignedAgent: { id: string; name: string } | null;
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
  const [pool,setPool] = useState("unassigned");
  const [page,setPage] = useState(1);
  const [pages,setPages] = useState(1);
  const [total,setTotal] = useState(0);
  const [teamId,setTeamId] = useState("");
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

  const teams = Array.from(new Map(agents.flatMap(a => a.teamMemberships.filter(m => m.team.isActive).map(m => [m.team.id,m.team] as const))).values());
  const eligible = agents.filter(a => a.isActive && (!teamId || a.teamMemberships.some(m => m.team.id === teamId)));
  const generation = React.useRef(0);
  const loadData = useCallback(async () => {
    const current = ++generation.current;
    setSelectedIds([]);
    setPreview(null);
    setLeads([]);
    setLoading(true);
    setError(null);
    try {
      const [leadsRes, usersRes, reqRes] = await Promise.all([
        apiFetch<{ items: LeadRow[]; total: number; totalPages: number }>(`/api/v1/leads?pageSize=100&page=${page}&assignmentPool=${pool}&poolTeam=${teamId}`),
        apiFetch<{ users: AgentOption[] }>("/api/v1/users"),
        apiFetch<{ requests: LeadRequestRow[] }>("/api/v1/lead-requests"),
      ]);
      if (current !== generation.current) return;
      setPages(leadsRes.totalPages);
      setTotal(leadsRes.total);
      if(page > leadsRes.totalPages) setPage(leadsRes.totalPages);
      setLeads(leadsRes.items.filter((l) => !l.isDnc));
      setAgents(
        usersRes.users.filter(
          (u) => (u.role === "TELECALLER" || u.role === "COUNSELLOR"),
        ),
      );
      setRequests(reqRes.requests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assignment pool");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [page,pool,teamId]);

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

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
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
          dryRun: !preview,
          teamId: teamId || undefined,
          pool,
          leadIds: selectedIds,
          mode,
          targetAgentId: mode === "MANUAL" ? targetAgentId : null,
          reason,
        }),
      });
      if (!preview) {
        const rows = new Map<string,{id:string;name:string;count:number}>();
        for(const item of res.assigned) {
          const row = rows.get(item.agentId) ?? {id:item.agentId,name:item.agentName,count:0};
          row.count++;
          rows.set(item.agentId,row);
        }
        setPreview({rows:[...rows.values()],skipped:res.skipped.map(item => item.reason)});
        return;
      }
      setResultMsg(`Assigned ${res.assigned.length} lead(s); skipped ${res.skipped.length}.`);
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to assign leads");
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

  const pendingRequests = requests.filter((r) => r.status === "PENDING");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Assign students</h1>
        <p className="mt-1 text-sm text-slate-600">
          Choose a team, select students and preview the split. Reassigning a student also moves their pending callbacks.
        </p>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadData} />}

      {resultMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}

      <details className="crm-card p-4 text-sm"><summary className="cursor-pointer font-semibold">Absent caller · Reclaim Untouched</summary>
        {agents.filter(a=>a.role==="TELECALLER").map(a=><div key={a.id} className="flex items-center justify-between border-b py-2">{a.name}<Reclaim id={a.id} name={a.name} done={loadData}/></div>)}
      </details>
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
          <label className="mb-1 block text-xs font-medium text-slate-700">Audit Reason</label>
          <input
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
          />
        </div>

        {pool==="unassigned" && [10,20].map(n=><button key={n} type="button" disabled={loading || leads.length<n}
          className="h-9 rounded-lg border border-blue-300 px-3 text-xs font-medium text-blue-700 disabled:opacity-40"
          onClick={()=>{setPreview(null);setSelectedIds(leads.slice(0,n).map(l=>l.id))}}>Select {n}</button>)}
        <button
          type="button"
          onClick={() => {setPreview(null);selectUnassigned()}}
          className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {selectedIds.length && selectedIds.length === leads.length ? "Clear page" : "Select page"}
        </button>

        <button
          type="submit"
          disabled={loading || selectedIds.length === 0 || preview?.rows.length === 0}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
        >
          <GitBranch className="h-3.5 w-3.5" />
          {preview ? "Confirm assignment" : "Preview split"} ({preview ? selectedIds.length-preview.skipped.length : selectedIds.length})
        </button>
        </fieldset>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          {mode === "ROUND_ROBIN" ? "Round robin takes turns. With 30 new students and 3 available callers in one team, each gets 10. Full callers are skipped." :
           mode === "LANGUAGE_BASED" ? "Prefer callers who speak the student’s language. If none are available, use another eligible caller." :
           mode === "WORKLOAD_BASED" ? "Give each student to the caller with the fewest open leads." : "Send these students to one caller within their lead limit."}
          {" "}Unassigned students reserved for a team stay within that team.
        </p>
        {preview && <div role="status" className="mt-4 rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
          <strong>Proposed split · No changes saved</strong>
          <div className="my-2 flex flex-wrap gap-2">{preview.rows.map(r=><span key={r.id} className="rounded-lg bg-white px-3 py-2">{r.name} · <b>{r.count}</b></span>)}</div>
          {!!preview.skipped.length && <p>{preview.skipped.length} skipped. {[...new Set(preview.skipped)].join(" ")}</p>}
          <p className="text-xs">The CRM rechecks availability at confirmation. The final split may change.</p>
        </div>}
      </form>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="mr-auto">{total} students · Page {page} of {pages}</span>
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
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/90 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Pick</th>
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">Course & Language</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Current Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(lead.id)}
                        disabled={submitting} aria-label={lead.studentName} onChange={() => {setPreview(null);toggleSelect(lead.id)}}
                      />
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {lead.studentName}{" "}
                      <span className="mono-code text-slate-500">({lead.leadCode})</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {lead.course?.code ?? "—"} · {lead.preferredLanguage}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone="neutral">{formatEnumLabel(lead.stage)}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {lead.assignedAgent?.name ?? <Badge tone="warning">Unassigned</Badge>}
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
