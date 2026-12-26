import {priorityLead} from "../leads/priority";
import type { AssignmentMode, Lead, User, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAuditLog } from "@/server/modules/audit";

export interface AgentCandidate {
  id: string;
  name: string;
  maxActiveLeads: number;
  activeLeadCount: number;
  preferredLanguages: string[];
  teamId: string | null;
  teamIds?: string[];
  lastAssignedAt: Date | null;
}

/**
 * Pure agent selection helper (testable without DB):
 * Filters out agents at or above capacity, prioritizes matching preferred language
 * when mode is LANGUAGE_BASED, and picks lowest workload then oldest assignment (round-robin).
 */
export function selectBestAgentForLead(
  lead: Pick<Lead, "preferredLanguage" | "isDnc" | "allowCall">,
  candidates: AgentCandidate[],
  mode: AssignmentMode,
): AgentCandidate | null {
  if (lead.isDnc || !lead.allowCall) {
    return null;
  }

  const available = candidates.filter((c) => c.maxActiveLeads <= 0 || c.activeLeadCount < c.maxActiveLeads);
  if (available.length === 0) return null;

  let pool = available;
  if (mode === "LANGUAGE_BASED" && lead.preferredLanguage) {
    const langMatches = available.filter((c) =>
      c.preferredLanguages.some((lang) => lang.toLowerCase() === lead.preferredLanguage.toLowerCase()),
    );
    if (langMatches.length > 0) {
      pool = langMatches;
    }
  }

  const sorted = [...pool].sort((a, b) => {
    if (mode === "WORKLOAD_BASED" && a.activeLeadCount !== b.activeLeadCount) {
      return a.activeLeadCount - b.activeLeadCount;
    }
    const aTime = a.lastAssignedAt ? a.lastAssignedAt.getTime() : 0;
    const bTime = b.lastAssignedAt ? b.lastAssignedAt.getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return a.activeLeadCount - b.activeLeadCount;
  });

  return sorted[0] ?? null;
}

interface AssignmentOptions {
  priorityHandoff?: boolean;
  dryRun?: boolean;
  absentId?: string;
  teamId?: string;
  allowedTeamIds?: string[];
  pool?: "unassigned" | "owned";
  leadIds: string[];
  targetAgentId?: string | null;
  mode: AssignmentMode;
  reason: string;
  actorId: string;
}

export function assignLeadsTransactionally(params: AssignmentOptions) {
  return prisma.$transaction(tx => allocate(tx, params), { isolationLevel: "Serializable", timeout: 30000 });
}

export async function allocate(tx: Prisma.TransactionClient, params: AssignmentOptions) {
  const { leadIds, targetAgentId, mode, reason, actorId } = params;

    const allowed = params.allowedTeamIds;
    const teams = params.teamId
      ? !allowed || allowed.includes(params.teamId) ? [params.teamId] : []
      : allowed;
    const membership = { team: { isActive: true }, ...(teams ? {teamId: {in: teams}} : {}) };
    const leads = await tx.lead.findMany({
      where: {
        id: { in: leadIds },
        ...(allowed
          ? params.pool === "unassigned"
            ? {
                OR: [
                  { assignedTeamId: null, assignedAgentId: null },
                  { assignedTeamId: { in: allowed } },
                ],
              }
            : { assignedTeamId: { in: allowed } }
          : {}),
      },
      orderBy: { id: "asc" },
    });

    const protectedIds = new Set((await tx.lead.findMany({
      where:{AND:[priorityLead,{id:{in:leads.map(l=>l.id)}}]},select:{id:true},
    })).map(l=>l.id));

    const eligibleAgentsRaw = await tx.user.findMany({
      where: {
        isActive: true,
        ...(params.absentId ? {id:{not:params.absentId}} : {}),
        role: params.priorityHandoff && allowed ? "TELECALLER" : targetAgentId ? { in: ["TELECALLER", "SUPERVISOR", "COUNSELLOR"] } : "TELECALLER",
        OR: [{teamMemberships: {some: membership}}, ...(!teams ? [{teamMemberships: {none: {}}}] : [])],
        ...(targetAgentId ? { id: targetAgentId } : {}),
      },
      orderBy: {id: "asc"},
      include: {
        teamMemberships: { where: membership, orderBy: {teamId: "asc"}, select: { teamId: true } },
        _count: {
          select: {
            assignedLeads: {
              where: {
                isDnc: false,
                stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
              },
            },
          },
        },
        assignmentsTo: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true },
        },
      },
    });

    const candidates: AgentCandidate[] = eligibleAgentsRaw.map((u: User & {
      teamMemberships: { teamId: string }[];
      _count: { assignedLeads: number };
      assignmentsTo: { createdAt: Date }[];
    }) => ({
      id: u.id,
      name: u.name,
      maxActiveLeads: u.maxActiveLeads,
      activeLeadCount: u._count.assignedLeads,
      preferredLanguages: u.preferredLanguages,
      teamIds: u.teamMemberships.map(m => m.teamId),
      teamId: u.teamMemberships[0]?.teamId ?? null,
      lastAssignedAt: u.assignmentsTo[0]?.createdAt ?? null,
    }));

    const assigned: { leadId: string; agentId: string; agentName: string }[] = [];
    const skipped: { leadId: string; reason: string }[] = [];

    let rotation = Math.max(Date.now(), ...candidates.map(c => c.lastAssignedAt?.getTime() ?? 0));
    for (const lead of leads) {
      if (["ADMITTED", "CLOSED_NOT_CONVERTED"].includes(lead.stage) ||
          (params.pool === "unassigned" && lead.assignedAgentId) ||
          (params.pool === "owned" && !lead.assignedAgentId)) {
        skipped.push({leadId: lead.id, reason: "Stage or ownership changed. Refresh the list."});
        continue;
      }
      if (protectedIds.has(lead.id) && !params.priorityHandoff) {
        skipped.push({leadId:lead.id,reason:"Protected callback or admission. Explicit handoff required."});
        continue;
      }
      if (lead.customFields && typeof lead.customFields === "object" && "deletionFlag" in lead.customFields) {
        skipped.push({leadId:lead.id, reason:"Marked for deletion"});
        continue;
      }
      if (lead.isDnc || !lead.allowCall) {
        skipped.push({ leadId: lead.id, reason: "Lead is marked Do Not Contact / call suppressed" });
        continue;
      }

      const ownTransfer=params.priorityHandoff && allowed;
      if(ownTransfer && (lead.assignedAgentId!==actorId || !lead.assignedTeamId || !allowed.includes(lead.assignedTeamId))){
        skipped.push({leadId:lead.id,reason:"Transfer only your own students within your team."});continue;
      }
      const reserved = !lead.assignedAgentId || ownTransfer ? lead.assignedTeamId : null;
      const others = candidates.filter(c => c.id !== lead.assignedAgentId && (!reserved || c.teamIds?.includes(reserved)));
      const chosen = targetAgentId
        ? others.find((c) => c.id === targetAgentId) ?? null
        : selectBestAgentForLead(lead, others, mode);

      if (!chosen) {
        skipped.push({ leadId: lead.id, reason: "No eligible active agent with available capacity" });
        continue;
      }

      if (chosen.maxActiveLeads > 0 && chosen.activeLeadCount >= chosen.maxActiveLeads) {
        skipped.push({
          leadId: lead.id,
          reason: `Agent ${chosen.name} reached active lead limit (${chosen.maxActiveLeads})`,
        });
        continue;
      }

      const previousAgentId = lead.assignedAgentId;
      const nextStage = lead.stage === "NEW" ? "ASSIGNED" : lead.stage;

      const assignedAt = new Date(++rotation);
      if (!params.dryRun) {
        await tx.lead.update({
          where: { id: lead.id },
          data: {
            assignedAgentId: chosen.id,
            assignedTeamId: reserved ?? chosen.teamId,
            assignedAt,
            stage: nextStage,
          },
        });

        await tx.leadAssignment.create({
          data: {
            leadId: lead.id,
            createdAt: assignedAt,
            fromAgentId: previousAgentId,
            toAgentId: chosen.id,
            assignedById: actorId,
            mode,
            reason,
          },
        });

        await writeAuditLog(
          {
            actorId,
            leadId: lead.id,
            action: protectedIds.has(lead.id) ? "PRIORITY_LEAD_TRANSFERRED" : "LEAD_ASSIGNED",
            entityType: "Lead",
            entityId: lead.id,
            summary: `Assigned lead ${lead.leadCode} to ${chosen.name} (${mode})`,
            metadata: { fromAgentId: previousAgentId, toAgentId: chosen.id, mode, reason },
          },
          tx,
        );

        if (previousAgentId) {
          if (protectedIds.has(lead.id)) {
            await tx.counsellingBooking.updateMany({where:{leadId:lead.id,counsellorId:previousAgentId,status:"BOOKED"},data:{counsellorId:chosen.id}});
          }
          await tx.followUpTask.updateMany({
            where: {leadId: lead.id, status: "PENDING"},
            data: {assignedToId: chosen.id},
          });
        }
      }
      const previous = candidates.find(c => c.id === previousAgentId);
      if (previous) previous.activeLeadCount -= 1;
      chosen.activeLeadCount += 1;
      chosen.lastAssignedAt = assignedAt;
      assigned.push({ leadId: lead.id, agentId: chosen.id, agentName: chosen.name });
    }

    return { assigned, skipped };
}
