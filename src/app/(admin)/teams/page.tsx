"use client";

import {canDeleteStaff} from "@/lib/staff-policy";
import React, { useCallback, useEffect, useState } from "react";
import type { UserRole } from "@prisma/client";
import { Check, Copy, KeyRound, ShieldOff, UserPlus, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { ROLE_LABELS } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { HandoverButton } from "@/components/HandoverModal";
import { QuickAssignButton } from "@/components/QuickAssignModal";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface QueueBreakdown {
  untouched: number;
  warm: number;
  overdue: number;
  notConnected: number;
  callsToday: number;
  idleWithWork: boolean;
}

interface StaffUser {
  reportingToId: string | null;
  id: string;
  name: string;
  email: string;
  username?: string;
  phoneE164?: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword?: boolean;
  maxActiveLeads: number;
  preferredLanguages: string[];
  teamMemberships: { team: { id: string; name: string; leadUserId?: string } }[];
  _count: { assignedLeads: number; sessions: number };
  queueBreakdown?: QueueBreakdown | null;
}

interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  leadUser: { id: string; name: string } | null;
  members: { user: { id: string; name: string } }[];
}

interface IssuedCredential {
  title: string;
  name?: string;
  role?: string;
  email: string;
  username?: string;
  temporaryPassword: string;
}

export default function TeamsPage() {
  const [teamName, setTeamName] = useState("");
  const [leadUserId, setLeadUserId] = useState("");
  const [savingTeam, setSavingTeam] = useState(false);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actorRole, setActorRole] = useState<UserRole>("TELECALLER");
  const [actorId, setActorId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedCredential | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [customResetPassword, setCustomResetPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  const [showCreateUser, setShowCreateUser] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    username: "",
    phone: "",
    role: "TELECALLER",
    teamId: "",
    reportingToId: "",
    maxActiveLeads: "100",
    temporaryPassword: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, tRes, meRes] = await Promise.all([
        apiFetch<{ users: StaffUser[] }>("/api/v1/users"),
        apiFetch<{ teams: TeamRow[] }>("/api/v1/teams"),
        apiFetch<{ user: { id: string; role: UserRole } }>("/api/v1/auth/me"),
      ]);
      setUsers(uRes.users);
      setTeams(tRes.teams);
      setActorRole(meRes.user.role);
      setActorId(meRes.user.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load staff & teams");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setError("Could not copy automatically. Please select and copy the password manually.");
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusBanner(null);
    setCreating(true);
    try {
      const res = await apiFetch<{
        user: { name: string; email: string; role: UserRole };
        temporaryPassword: string;
      }>("/api/v1/users", {
        method: "POST",
        body: JSON.stringify({
          name: newUser.name,
          email: newUser.email,
          username: newUser.username.trim() || undefined,
          phone: newUser.phone || null,
          role: newUser.role,
          teamId: newUser.teamId || null,
          reportingToId: newUser.reportingToId || null,
          maxActiveLeads: Number(newUser.maxActiveLeads || 100),
          temporaryPassword: newUser.temporaryPassword.trim() || undefined,
        }),
      });
      setIssuedCred({
        title: "Staff Account Created",
        name: res.user.name,
        role: ROLE_LABELS[res.user.role],
        email: res.user.email,
        username: newUser.username.trim() || undefined,
        temporaryPassword: res.temporaryPassword,
      });
      setShowCreateUser(false);
      setNewUser({
        name: "",
        email: "",
        username: "",
        phone: "",
        role: "TELECALLER",
        teamId: "",
        reportingToId: "",
        maxActiveLeads: "100",
        temporaryPassword: "",
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create staff account");
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    setResetting(true);
    try {
      const custom = customResetPassword.trim();
      const res = await apiFetch<{ temporaryPassword: string }>(
        `/api/v1/users/${resetTarget.id}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify({
            mode: "temporary_password",
            ...(custom ? { customPassword: custom } : {}),
          }),
        },
      );
      setIssuedCred({
        title: "Password Set / Reset",
        name: resetTarget.name,
        role: ROLE_LABELS[resetTarget.role],
        email: resetTarget.email,
        username: resetTarget.username,
        temporaryPassword: res.temporaryPassword,
      });
      setResetTarget(null);
      setCustomResetPassword("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reset failed");
    } finally {
      setResetting(false);
    }
  };

  const handleRevokeSessions = async (userId: string, email: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ revokedCount: number }>(
        `/api/v1/users/${userId}/revoke-sessions`,
        { method: "POST" },
      );
      setStatusBanner(`Revoked ${res.revokedCount} active web/Android session(s) for ${email}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Revoke failed");
    }
  };

  const managerOptions = (role: string) =>
    users
      .filter((u) => u.isActive && u.role === (role === "TELECALLER" ? "SUPERVISOR" : "ADMIN"))
      .map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ));

  async function changeManager(userId: string, reportingToId: string) {
    setError(null);
    try {
      await apiFetch("/api/v1/users", {
        method: "PATCH",
        body: JSON.stringify({ userId, reportingToId: reportingToId || null }),
      });
      await loadData();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function changeUserTeam(userId: string, teamId: string) {
    setError(null);
    try {
      await apiFetch("/api/v1/users", {
        method: "PATCH",
        body: JSON.stringify({ userId, teamId: teamId || null }),
      });
      await loadData();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function changeTeamLead(teamId: string, nextLeadId: string) {
    setError(null);
    try {
      await apiFetch("/api/v1/teams", {
        method: "PATCH",
        body: JSON.stringify({ teamId, leadUserId: nextLeadId || null }),
      });
      await loadData();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const handleToggleActive = async (user: StaffUser) => {
    setError(null);
    try {
      await apiFetch("/api/v1/users", {
        method: "PATCH",
        body: JSON.stringify({ userId: user.id, isActive: !user.isActive }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update user status");
    }
  };

  const dialog=React.useRef<HTMLDialogElement>(null);
  const [removing,setRemoving]=useState<StaffUser|null>(null);
  const [confirmation,setConfirmation]=useState("");
  const [deleting,setDeleting]=useState(false);
  const [removeError,setRemoveError]=useState("");
  async function deleteStaff(){
    if(!removing || deleting || confirmation.trim().toLowerCase()!==removing.email.toLowerCase()) return;
    setDeleting(true);
    try {
      await apiFetch("/api/v1/users",{method:"DELETE",body:JSON.stringify({userId:removing.id,confirmEmail:confirmation})});
      dialog.current?.close();
      setStatusBanner("Deleted "+removing.name+"’s login. Historical activity was retained.");
      await loadData();
    } catch(e){ setRemoveError((e as Error).message); }
    finally { setDeleting(false); }
  }

  const isSupervisor = actorRole === "SUPERVISOR";
  const isAdmin = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";

  const loginUrl =
    typeof window !== "undefined" ? `${window.location.origin}/login` : "https://crm.rachakondasolutions.com/login";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {isSupervisor ? "My Team & Telecallers" : "Teams, Staff & Access Control"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isSupervisor
              ? "Create your own team and add Telecaller accounts for it. You can set or reset temporary passwords for your team's callers."
              : "Admin-managed accounts only (no public sign-up). Set a custom temporary password or auto-generate one, with forced rotation on first login."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateUser(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-primary-hover)]"
        >
          <UserPlus className="h-4 w-4" />
          Create Staff Account
        </button>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadData} />}

      {statusBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-950">
          {statusBanner}
        </div>
      )}

      {/* Staff Directory — Responsive Mobile Cards (no right-swipe!) + Compact Desktop Table */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
        {loading ? (
          <LoadingRows rows={5} />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-[var(--border-default)] md:hidden">
              {users.map((u) => {
                const qb = u.queueBreakdown;
                const canHandover =
                  (isAdmin || isSupervisor) && ["TELECALLER", "COUNSELLOR"].includes(u.role) && u._count.assignedLeads > 0;
                return (
                  <article key={u.id} className="space-y-2.5 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{u.name}</span>
                          {qb?.idleWithWork && <Badge tone="danger">Idle · Absent?</Badge>}
                        </div>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">{u.email}</p>
                        {u.username && <p className="text-[10px] text-[var(--text-muted)]">@{u.username}</p>}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge tone="info">{ROLE_LABELS[u.role]}</Badge>
                        <Badge tone={u.isActive ? "success" : "danger"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        Team: <strong className="text-[var(--text-primary)]">{u.teamMemberships[0]?.team.name ?? "None"}</strong>
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        Leads: <strong className="tabular-nums text-[var(--text-primary)]">{u._count.assignedLeads}/{u.maxActiveLeads}</strong>
                      </span>
                      {qb && ["TELECALLER", "COUNSELLOR"].includes(u.role) && (
                        <span className="text-[var(--text-secondary)]">
                          Today: <strong className="tabular-nums text-[var(--text-primary)]">{qb.callsToday} calls</strong>
                        </span>
                      )}
                      {u.mustChangePassword && <Badge tone="warning">Must Rotate Pwd</Badge>}
                    </div>

                    {qb && ["TELECALLER", "COUNSELLOR"].includes(u.role) && (qb.untouched > 0 || qb.warm > 0 || qb.overdue > 0 || qb.notConnected > 0) && (
                      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {qb.untouched} untouched
                        </span>
                        {qb.warm > 0 && (
                          <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {qb.warm} warm
                          </span>
                        )}
                        {qb.overdue > 0 && (
                          <span className="rounded-md bg-rose-100 px-2 py-0.5 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                            {qb.overdue} overdue
                          </span>
                        )}
                        {qb.notConnected > 0 && (
                          <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            {qb.notConnected} retry
                          </span>
                        )}
                      </div>
                    )}

                    {isAdmin && u.role !== "SUPER_ADMIN" && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label={"Team for " + u.name}
                          className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs"
                          value={u.teamMemberships[0]?.team.id || ""}
                          onChange={(e) => changeUserTeam(u.id, e.target.value)}
                        >
                          <option value="">No team</option>
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        {["TELECALLER", "SUPERVISOR"].includes(u.role) && (
                          <select
                            className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs"
                            aria-label={"Reporting To for " + u.name}
                            value={u.reportingToId || ""}
                            onChange={(e) => changeManager(u.id, e.target.value)}
                          >
                            <option value="">
                              {u.role === "TELECALLER"
                                ? users.find((m) => m.id === u.teamMemberships[0]?.team.leadUserId)?.name ?? "No lead"
                                : "Choose manager"}
                            </option>
                            {managerOptions(u.role)}
                          </select>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {(isAdmin || isSupervisor) && ["TELECALLER", "COUNSELLOR"].includes(u.role) && (
                        <QuickAssignButton
                          targetAgentId={u.id}
                          targetAgentName={u.name}
                          callers={users.filter((x) => x.isActive && ["TELECALLER", "COUNSELLOR"].includes(x.role))}
                          onDone={loadData}
                          label="Assign"
                          compact
                        />
                      )}
                      {canHandover && (
                        <HandoverButton
                          agentId={u.id}
                          agentName={u.name}
                          teammates={users}
                          onDone={loadData}
                          label="Handover"
                          compact
                        />
                      )}
                      {(isAdmin || (isSupervisor && u.role === "TELECALLER")) && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setCustomResetPassword("");
                            setError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          <KeyRound className="h-3 w-3" />
                          Reset Pwd
                        </button>
                      )}
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRevokeSessions(u.id, u.email)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                          >
                            <ShieldOff className="h-3 w-3" />
                            Revoke
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                          >
                            {u.isActive ? "Disable" : "Enable"}
                          </button>
                          {canDeleteStaff({ id: actorId, role: actorRole }, u) && (
                            <button
                              type="button"
                              onClick={() => {
                                setRemoving(u);
                                setConfirmation("");
                                setRemoveError("");
                                dialog.current?.showModal();
                              }}
                              className="rounded-lg border border-red-300 bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30"
                            >
                              Delete
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-secondary)] uppercase">
                  <tr>
                    <th className="px-4 py-3">Staff Member</th>
                    <th className="px-3 py-3">Role / Status</th>
                    <th className="px-3 py-3">Team</th>
                    {isAdmin && <th className="px-3 py-3">Reporting To</th>}
                    <th className="px-3 py-3">Queue Breakdown</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {users.map((u) => {
                    const qb = u.queueBreakdown;
                    const canHandover =
                      (isAdmin || isSupervisor) && ["TELECALLER", "COUNSELLOR"].includes(u.role) && u._count.assignedLeads > 0;
                    return (
                      <tr key={u.id} className="hover:bg-[var(--bg-subtle)]/50">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--text-primary)]">{u.name}</span>
                            {qb?.idleWithWork && <Badge tone="danger">Idle</Badge>}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">{u.email}</div>
                          {u.username && <div className="text-[10px] text-[var(--text-muted)]">@{u.username}</div>}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <Badge tone="info">{ROLE_LABELS[u.role]}</Badge>
                            <div className="flex flex-wrap gap-1">
                              <Badge tone={u.isActive ? "success" : "danger"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                              {u.mustChangePassword && <Badge tone="warning">Rotate Pwd</Badge>}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {!isAdmin || u.role === "SUPER_ADMIN" ? (
                            <span className="text-[var(--text-secondary)]">{u.teamMemberships[0]?.team.name ?? "—"}</span>
                          ) : (
                            <select
                              aria-label={"Team for " + u.name}
                              className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs"
                              value={u.teamMemberships[0]?.team.id || ""}
                              onChange={(e) => changeUserTeam(u.id, e.target.value)}
                            >
                              <option value="">No team</option>
                              {teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        {isAdmin && (
                          <td className="px-3 py-3">
                            {["TELECALLER", "SUPERVISOR"].includes(u.role) ? (
                              <select
                                className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs"
                                aria-label={"Reporting To for " + u.name}
                                value={u.reportingToId || ""}
                                onChange={(e) => changeManager(u.id, e.target.value)}
                              >
                                <option value="">
                                  {u.role === "TELECALLER"
                                    ? users.find((m) => m.id === u.teamMemberships[0]?.team.leadUserId)?.name ?? "No lead"
                                    : "Choose manager"}
                                </option>
                                {managerOptions(u.role)}
                              </select>
                            ) : (
                              "—"
                            )}
                          </td>
                        )}
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-semibold tabular-nums">
                            {u._count.assignedLeads} / {u.maxActiveLeads}
                            <span className="ml-1.5 text-[10px] font-normal text-[var(--text-muted)]">
                              ({u._count.sessions} sess)
                            </span>
                          </div>
                          {qb && ["TELECALLER", "COUNSELLOR"].includes(u.role) && (
                            <div className="mt-1 flex flex-wrap gap-1 text-[10px] font-medium">
                              <span>{qb.untouched} new</span>
                              {qb.warm > 0 && <span className="text-emerald-700 dark:text-emerald-400">· {qb.warm} warm</span>}
                              {qb.overdue > 0 && <span className="font-bold text-rose-600">· {qb.overdue} overdue</span>}
                              {qb.notConnected > 0 && <span className="text-amber-600">· {qb.notConnected} retry</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {(isAdmin || isSupervisor) && ["TELECALLER", "COUNSELLOR"].includes(u.role) && (
                              <QuickAssignButton
                                targetAgentId={u.id}
                                targetAgentName={u.name}
                                callers={users.filter((x) => x.isActive && ["TELECALLER", "COUNSELLOR"].includes(x.role))}
                                onDone={loadData}
                                label="Assign"
                                compact
                              />
                            )}
                            {canHandover && (
                              <HandoverButton
                                agentId={u.id}
                                agentName={u.name}
                                teammates={users}
                                onDone={loadData}
                                label="Handover"
                                compact
                              />
                            )}
                            {(isAdmin || (isSupervisor && u.role === "TELECALLER")) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(u);
                                  setCustomResetPassword("");
                                  setError(null);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                              >
                                <KeyRound className="h-3 w-3" />
                                Reset Pwd
                              </button>
                            )}
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeSessions(u.id, u.email)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                                >
                                  <ShieldOff className="h-3 w-3" />
                                  Revoke
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(u)}
                                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                                >
                                  {u.isActive ? "Disable" : "Enable"}
                                </button>
                                {canDeleteStaff({ id: actorId, role: actorRole }, u) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRemoving(u);
                                      setConfirmation("");
                                      setRemoveError("");
                                      dialog.current?.showModal();
                                    }}
                                    className="rounded-lg border border-red-300 bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30"
                                  >
                                    Delete
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Teams Summary */}
      <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Teams</h2>
        <p className="mb-3 text-xs text-slate-600">
          Choose a supervisor to lead each team. Select the team when creating telecaller accounts and importing students.
        </p>
        <form
          className="mb-4 flex flex-wrap gap-2 text-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingTeam(true);
            setError(null);
            try {
              await apiFetch("/api/v1/teams", {
                method: "POST",
                body: JSON.stringify({ name: teamName.trim(), leadUserId: leadUserId || null }),
              });
              setTeamName("");
              setLeadUserId("");
              await loadData();
            } catch (err) {
              setError(err instanceof ApiError ? err.message : "Could not create team");
            } finally {
              setSavingTeam(false);
            }
          }}
        >
          <input
            required
            minLength={2}
            maxLength={100}
            className="h-10 rounded-lg border border-slate-300 px-3"
            aria-label="New team name"
            placeholder="New team name"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
          />
          {isAdmin && (
            <select
              aria-label="Team lead"
              className="h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3"
              value={leadUserId}
              onChange={(e) => setLeadUserId(e.target.value)}
            >
              <option value="">No designated lead</option>
              {users
                .filter((u) => u.isActive && u.role === "SUPERVISOR")
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          )}
          <button
            type="submit"
            disabled={savingTeam || teamName.trim().length < 2}
            className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white disabled:opacity-50"
          >
            Create team
          </button>
        </form>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {teams.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 p-4 space-y-2">
              <div>
                <div className="font-semibold text-slate-900">{t.name}</div>
                <div className="mt-0.5 text-xs text-slate-500">{t.description ?? "—"}</div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                <span>Members: {t.members.length}</span>
                {isAdmin ? (
                  <label className="flex items-center gap-1.5">
                    <span className="text-slate-500">Lead:</span>
                    <select
                      aria-label={"Team lead for " + t.name}
                      className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
                      value={t.leadUser?.id || ""}
                      onChange={(e) => changeTeamLead(t.id, e.target.value)}
                    >
                      <option value="">No designated lead</option>
                      {users
                        .filter((u) => u.isActive && u.role === "SUPERVISOR")
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ) : (
                  <span className="text-slate-600">
                    Lead: <strong>{t.leadUser?.name ?? (t.leadUser?.id === actorId ? "You" : "—")}</strong>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <dialog ref={dialog} aria-labelledby="remove-staff-title" onCancel={e=>{if(deleting)e.preventDefault()}}
        onClose={()=>setRemoving(null)} className="fixed inset-0 m-auto w-[92vw] max-w-sm rounded-2xl bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] backdrop:bg-black/60">
        <h2 id="remove-staff-title" className="text-lg font-bold">Delete employee login?</h2>
        {removing && <div className="mt-3 space-y-4 text-sm">
          <p><strong>{removing.name}</strong> will lose access on all devices. Open telecaller work moves to their active Team Lead. Calls, admissions and revenue credit stay in reports. You cannot re-enable a deleted login.</p>
          <label className="block">Type <strong className="break-all">{removing.email}</strong> to confirm
            <input className="mt-2 h-11 w-full rounded-lg border px-3" type="email" autoComplete="off" value={confirmation}
              onChange={e=>setConfirmation(e.target.value)} disabled={deleting}/></label>
          {removeError && <p role="alert" className="text-red-600 dark:text-red-300">{removeError}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" className="min-h-11 px-3" disabled={deleting} onClick={()=>dialog.current?.close()}>Cancel</button>
            <button type="button" className="min-h-11 rounded-xl bg-red-700 px-4 font-semibold text-white disabled:opacity-40"
              disabled={deleting || !confirmation.trim() || confirmation.trim().toLowerCase()!==removing.email.toLowerCase()}
              onClick={deleteStaff}>{deleting?"Deleting…":"Delete employee"}</button>
          </div>
        </div>}
      </dialog>
      {/* Create Staff Modal */}
      {showCreateUser && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateUser}
            className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
              <h2 className="text-base font-semibold">Create Staff Account</h2>
              <button type="button" onClick={() => setShowCreateUser(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 overflow-y-auto px-5 py-4">
            <p className="text-xs text-slate-500">
              Enter a temporary password below or leave blank to auto-generate one. Staff must change it on first login.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Full Name *</label>
              <input
                required
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Work Email *</label>
              <input
                type="email"
                required
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Username (optional)
              <input
                value={newUser.username}
                autoComplete="off"
                placeholder="e.g. caller01"
                minLength={3}
                maxLength={40}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Temporary Password (optional)
              <input
                type="text"
                autoComplete="new-password"
                placeholder="Leave blank to auto-generate (min 8: A-Z, a-z, 0-9/symbol)"
                value={newUser.temporaryPassword}
                onChange={(e) => setNewUser({ ...newUser, temporaryPassword: e.target.value })}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
                <select
                  value={isSupervisor ? "TELECALLER" : newUser.role}
                  disabled={isSupervisor}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value, reportingToId: "" })}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs disabled:bg-slate-50"
                >
                  <option value="TELECALLER">Telecaller</option>
                  {actorRole==="COUNSELLOR" ? <option value="SUPERVISOR">Team Lead</option> : !isSupervisor && (
                    <>
                      <option value="COUNSELLOR">Department Incharge</option>
                      <option value="SUPERVISOR">Team lead (Supervisor)</option>
                      <option value="ADMIN">Admin</option>
                      <option value="MARKETING">Marketing</option>
                      <option value="AUDITOR">Auditor</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Max Active Leads</label>
                <input
                  type="number"
                  value={newUser.maxActiveLeads}
                  onChange={(e) => setNewUser({ ...newUser, maxActiveLeads: e.target.value })}
                  className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs"
                />
              </div>
            </div>
            <div>
              {(isAdmin || actorRole==="COUNSELLOR") && ["TELECALLER", "SUPERVISOR"].includes(newUser.role) && (
                <label className="mb-2 block text-xs font-medium text-slate-700">
                  Reporting To
                  <select
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-normal"
                    value={newUser.reportingToId}
                    onChange={(e) => setNewUser({ ...newUser, reportingToId: e.target.value })}
                  >
                    <option value="">
                      {newUser.role === "TELECALLER" ? "Use team lead" : "Choose admin manager"}
                    </option>
                    {managerOptions(newUser.role)}
                  </select>
                </label>
              )}
              <label className="mb-1 block text-xs font-medium text-slate-700">Team</label>
              <select
                value={newUser.teamId}
                onChange={(e) => setNewUser({ ...newUser, teamId: e.target.value })}
                className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="">None</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--border-default)] px-5 py-3">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create & Issue Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Set / Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <form
            onSubmit={handleConfirmResetPassword}
            className="max-h-[86dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Set / Reset Password</h2>
              <button type="button" onClick={() => setResetTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Resetting password for <strong>{resetTarget.name}</strong> ({resetTarget.email}). All active sessions will be revoked and they must set their own password on next login.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Custom Temporary Password (optional)
              </label>
              <input
                type="text"
                autoComplete="new-password"
                value={customResetPassword}
                onChange={(e) => setCustomResetPassword(e.target.value)}
                placeholder="Leave blank to auto-generate (min 8: A-Z, a-z, 0-9/symbol)"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting}
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                {resetting ? "Saving..." : customResetPassword.trim() ? "Set Password" : "Generate Temp Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Issued Credential Modal with Copy Buttons */}
      {issuedCred && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <div className="max-h-[86dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-amber-300 bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{issuedCred.title}</h2>
                <p className="mt-0.5 text-xs text-amber-800">
                  Copy and share securely now — this password will not be shown again.
                </p>
              </div>
              <button type="button" onClick={() => setIssuedCred(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-slate-900">
              {issuedCred.name && (
                <div>
                  <span className="text-slate-600">Name: </span>
                  <strong>{issuedCred.name}</strong> {issuedCred.role ? `(${issuedCred.role})` : ""}
                </div>
              )}
              <div>
                <span className="text-slate-600">Email: </span>
                <span className="font-mono font-semibold">{issuedCred.email}</span>
              </div>
              {issuedCred.username && (
                <div>
                  <span className="text-slate-600">Username: </span>
                  <span className="font-mono font-semibold">{issuedCred.username}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-white px-3 py-2">
                <span className="font-mono text-sm font-bold text-slate-950 select-all">
                  {issuedCred.temporaryPassword}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("pwd", issuedCred.temporaryPassword)}
                  className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                >
                  {copiedField === "pwd" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedField === "pwd" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  copyText(
                    "all",
                    `Rachakonda CRM Login\nURL: ${loginUrl}\nEmail: ${issuedCred.email}${
                      issuedCred.username ? `\nUsername: ${issuedCred.username}` : ""
                    }\nTemporary Password: ${issuedCred.temporaryPassword}\n(You will be asked to set your own password on first login.)`,
                  )
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                {copiedField === "all" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedField === "all" ? "Login Details Copied" : "Copy Full Login Details"}
              </button>
              <button
                type="button"
                onClick={() => setIssuedCred(null)}
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-medium text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
