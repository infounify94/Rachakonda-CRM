"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { UserRole } from "@prisma/client";
import { KeyRound, ShieldOff, UserPlus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { ROLE_LABELS } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface StaffUser {
  reportingToId:string|null;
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
  teamMemberships: { team: { id: string; name: string; leadUserId?:string } }[];
  _count: { assignedLeads: number; sessions: number };
}

interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  leadUser: { name: string } | null;
  members: { user: { id: string; name: string } }[];
}

export default function TeamsPage() {
  const [teamName,setTeamName] = useState("");
  const [leadUserId,setLeadUserId] = useState("");
  const [savingTeam,setSavingTeam] = useState(false);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [credentialBanner, setCredentialBanner] = useState<string | null>(null);

  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "", username: "",
    phone: "",
    role: "TELECALLER",
    teamId: "", reportingToId:"",
    maxActiveLeads: "100",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, tRes] = await Promise.all([
        apiFetch<{ users: StaffUser[] }>("/api/v1/users"),
        apiFetch<{ teams: TeamRow[] }>("/api/v1/teams"),
      ]);
      setUsers(uRes.users);
      setTeams(tRes.teams);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load staff & teams");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCredentialBanner(null);
    try {
      const res = await apiFetch<{
        user: { email: string };
        temporaryPassword: string;
      }>("/api/v1/users", {
        method: "POST",
        body: JSON.stringify({
          name: newUser.name,
          email: newUser.email,
          username: newUser.username.trim() || undefined,
          phone: newUser.phone || null,
          role: newUser.role,
          teamId: newUser.teamId || null, reportingToId:newUser.reportingToId||null,
          maxActiveLeads: Number(newUser.maxActiveLeads || 100),
        }),
      });
      setCredentialBanner(
        `Created ${res.user.email} — Temporary Password (share once securely): ${res.temporaryPassword}`,
      );
      setShowCreateUser(false);
      setNewUser({
        name: "",
        email: "", username: "",
        phone: "",
        role: "TELECALLER",
        teamId: "", reportingToId:"",
        maxActiveLeads: "100",
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create staff account");
    }
  };

  const handleResetPassword = async (userId: string, email: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ temporaryPassword: string }>(
        `/api/v1/users/${userId}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify({ mode: "temporary_password" }),
        },
      );
      setCredentialBanner(
        `Password reset for ${email} (active sessions revoked) — New Temporary Password: ${res.temporaryPassword}`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reset failed");
    }
  };

  const handleRevokeSessions = async (userId: string, email: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ revokedCount: number }>(
        `/api/v1/users/${userId}/revoke-sessions`,
        { method: "POST" },
      );
      setCredentialBanner(`Revoked ${res.revokedCount} active web/Android session(s) for ${email}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Revoke failed");
    }
  };

  const managerOptions=(role:string)=>users.filter(u=>u.isActive && u.role===(role==="TELECALLER"?"SUPERVISOR":"ADMIN"))
    .map(u=><option key={u.id} value={u.id}>{u.name}</option>);
  async function changeManager(userId:string,reportingToId:string){
    try{
      await apiFetch("/api/v1/users",{method:"PATCH",body:JSON.stringify({userId,reportingToId:reportingToId||null})});
      await loadData();
    }catch(e){setError((e as Error).message)}
  }
  const handleToggleActive = async (user: StaffUser) => {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Teams, Staff & Access Control</h1>
          <p className="mt-1 text-sm text-slate-600">
            Admin-managed accounts only (no public sign-up). Supports temporary passwords, forced rotation, and instant device/session revocation.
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

      {credentialBanner && (
        <div className="mono-code rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-950">
          {credentialBanner}
        </div>
      )}

      {/* Staff Directory */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-white">
        {loading ? (
          <LoadingRows rows={5} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Staff Member</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Reporting To</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Assigned Leads</th>
                  <th className="px-4 py-3">Active Sessions</th>
                  <th className="px-4 py-3">Security Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{u.name}</div>
                      <div className="text-slate-500">{u.email}</div>
                      {u.username && <div>Username · {u.username}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="info">{ROLE_LABELS[u.role]}</Badge>
                    </td>
                    <td className="px-4">
                      {["TELECALLER","SUPERVISOR"].includes(u.role)?<select className="h-9 rounded-lg border px-2" aria-label={"Reporting To for "+u.name}
                        value={u.reportingToId||""} onChange={e=>changeManager(u.id,e.target.value)}>
                        <option value="">{u.role==="TELECALLER"?users.find(m=>m.id===u.teamMemberships[0]?.team.leadUserId)?.name??"No team lead":"Choose admin manager"}</option>
                        {managerOptions(u.role)}
                      </select>:"—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={u.isActive ? "success" : "danger"}>
                          {u.isActive ? "Active" : "Disabled"}
                        </Badge>
                        {u.mustChangePassword && <Badge tone="warning">Must Rotate Pwd</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      {u._count.assignedLeads} / {u.maxActiveLeads}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">{u._count.sessions}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleResetPassword(u.id, u.email)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <KeyRound className="h-3 w-3" />
                          Reset Pwd
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeSessions(u.id, u.email)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <ShieldOff className="h-3 w-3" />
                          Revoke Sessions
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {u.isActive ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Teams Summary */}
      <div className="rounded-xl border border-[var(--border-default)] bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Teams</h2>
        <p className="mb-3 text-xs text-slate-600">Choose a supervisor to lead the team. Select this team when creating telecaller accounts and importing students.</p>
        <form className="mb-4 flex flex-wrap gap-2 text-sm" onSubmit={async e=>{
          e.preventDefault();
          setSavingTeam(true);
          setError(null);
          try {
            await apiFetch("/api/v1/teams",{method:"POST",body:JSON.stringify({name:teamName.trim(),leadUserId:leadUserId || null})});
            setTeamName("");
            setLeadUserId("");
            await loadData();
          } catch(err) {
            setError(err instanceof ApiError ? err.message : "Could not create team");
          } finally {setSavingTeam(false)}
        }}>
          <input required minLength={2} maxLength={100} className="h-10 rounded-lg border px-3" aria-label="New team name" placeholder="New team name" value={teamName} onChange={e=>setTeamName(e.target.value)} />
          <select aria-label="Team lead" className="h-10 max-w-full rounded-lg border px-3" value={leadUserId} onChange={e=>setLeadUserId(e.target.value)}>
            <option value="">No designated lead</option>
            {users.filter(u=>u.isActive && u.role==="SUPERVISOR").map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <button type="submit" disabled={savingTeam || teamName.trim().length<2} className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white disabled:opacity-50">Create team</button>
        </form>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {teams.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 p-4">
              <div className="font-semibold text-slate-900">{t.name}</div>
              <div className="mt-0.5 text-xs text-slate-500">{t.description ?? "—"}</div>
              <div className="mt-2 text-xs text-slate-700">
                Lead: {t.leadUser?.name ?? "—"} • Members: {t.members.length}
              </div>
            </div>
          ))}
        </div>
      </div>

      {showCreateUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-md space-y-3.5 rounded-xl bg-white p-6 shadow-xl"
          >
            <h2 className="text-base font-semibold text-slate-900">Create Staff Account</h2>
            <p className="text-xs text-slate-500">
              A strong temporary password will be generated once and forced to rotate on first login.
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
              <input value={newUser.username} autoComplete="off" placeholder="e.g. caller01"
                minLength={3} maxLength={40} onChange={e => setNewUser({ ...newUser, username: e.target.value })}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs" />
              <span className="mt-1 block font-normal">Sign in with email or username and password. No Google account needed.</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value,reportingToId:"" })}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="TELECALLER">Telecaller</option>
                  <option value="COUNSELLOR">Counsellor</option>
                  <option value="SUPERVISOR">Team lead (Supervisor)</option>
                  <option value="ADMIN">Admin</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="AUDITOR">Auditor</option>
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
              {["TELECALLER","SUPERVISOR"].includes(newUser.role)&&<label className="mb-3 block text-xs">Reporting To
                <select className="mt-1 h-10 w-full rounded-lg border px-2" value={newUser.reportingToId}
                  onChange={e=>setNewUser({...newUser,reportingToId:e.target.value})}>
                  <option value="">{newUser.role==="TELECALLER"?"Use team lead":"Choose admin manager"}</option>{managerOptions(newUser.role)}
                </select></label>}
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
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="h-9 rounded-lg border border-slate-300 px-3.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-medium text-white"
              >
                Create & Issue Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
