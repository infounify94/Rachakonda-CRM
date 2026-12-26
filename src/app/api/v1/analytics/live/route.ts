import {buildLeadScopeWhere} from "@/server/auth/rbac";
import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { startOfIstDay } from "@/lib/date-ist";
import { computeBreakAdherence } from "@/server/modules/analytics/compute-metrics";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const teamId = url.searchParams.get("teamId") || undefined;
  const agentIdFilter = url.searchParams.get("agentId") || undefined;
  const campaign = url.searchParams.get("campaign")?.trim() || undefined;

  const now = new Date();
  const startOfToday = startOfIstDay(now);

  // Scope visible agents by role (never let ?teamId overwrite supervisor scope)
  const supervisorTeamScope =
    auth.actor.role === "SUPERVISOR"
      ? Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]))
      : null;

  const userFilters: Prisma.UserWhereInput[] = [
    { isActive: true },
    { role: { in: ["TELECALLER", "SUPERVISOR", "COUNSELLOR"] } },
  ];
  if (auth.actor.role === "TELECALLER") {
    userFilters.push({ id: auth.actor.id });
  } else if (supervisorTeamScope !== null) {
    if (supervisorTeamScope.length === 0) {
      userFilters.push({ id: auth.actor.id });
    } else {
      userFilters.push({ teamMemberships: { some: { teamId: { in: supervisorTeamScope } } } });
    }
  }
  if (teamId) {
    if (supervisorTeamScope !== null && !supervisorTeamScope.includes(teamId)) {
      return NextResponse.json({ error: "FORBIDDEN", message: "Access denied for requested team" }, { status: 403 });
    }
    userFilters.push({ teamMemberships: { some: { teamId } } });
  }
  if (agentIdFilter && auth.actor.role !== "TELECALLER") {
    userFilters.push({ id: agentIdFilter });
  }
  const userWhere: Prisma.UserWhereInput = { AND: userFilters };

  const campaignFilter: Prisma.LeadWhereInput | undefined = campaign
    ? {
        OR: [
          { campaignName: { contains: campaign, mode: "insensitive" } },
          { utmCampaign: { contains: campaign, mode: "insensitive" } },
        ],
      }
    : undefined;

  const leadFilterWhere: Prisma.LeadWhereInput = {
    AND:[buildLeadScopeWhere(auth.actor)],
    ...campaignFilter,
    ...(supervisorTeamScope ? {assignedTeamId:{in:supervisorTeamScope}} : {}),
  };
  const [teams, agents, activeCallsRaw, todayCalls, assignedLeadCounts, pendingFollowUps, breakLogs] =
    await Promise.all([
      prisma.team.findMany({
        where: { isActive: true, ...(supervisorTeamScope ? { id:{in:supervisorTeamScope} } : {}) },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.user.findMany({
        where: userWhere,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          availabilityStatus: true,
          availabilityUpdatedAt: true,
          breakAllowanceMinutes: true,
          maxActiveLeads: true,
          teamMemberships: {
            select: {
              team: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { name: "asc" },
      }),
      prisma.callRecord.findMany({
        where: {
          endedAt: null,
          callStatus: { in: ["INITIATED", "RINGING", "ANSWERED"] },
          ...loggedCall,
          ...(leadFilterWhere ? { lead: leadFilterWhere } : {}),
        },
        include: {
          lead: {
            select: {
              id: true,
              leadCode: true,
              studentName: true,
              campaignName: true,
              course: { select: { code: true } },
            },
          },
          agent: { select: { id: true, name: true } },
        },
        orderBy: { startedAt: "desc" },
      }),
      prisma.callRecord.findMany({
        where: {
          startedAt: { gte: startOfToday },
          ...loggedCall,
          ...(leadFilterWhere ? { lead: leadFilterWhere } : {}),
        },
        select: {
          agentId: true,
          createdAt: true,
          endedAt: true,
          connectivityDisposition: true,
          connectedDurationSeconds: true,
          startedAt: true,
        },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          assignedAgentId: { not: null },
          isDnc: false,
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
          ...(leadFilterWhere ?? {}),
        },
        _count: { _all: true },
      }),
      prisma.followUpTask.findMany({
        where: {
          status: "PENDING",
          ...(leadFilterWhere ? { lead: leadFilterWhere } : {}),
        },
        select: {
          assignedToId: true,
          dueAt: true,
        },
      }),
      prisma.agentPresenceLog.findMany({
        where: {
          startedAt: { gte: startOfToday },
          status: "ON_BREAK",
        },
        select: {
          userId: true,
          startedAt: true,
          endedAt: true,
          durationSeconds: true,
        },
      }),
    ]);

  const visibleAgentIds = new Set(agents.map((a) => a.id));
  const activeCallByAgent = new Map<string, (typeof activeCallsRaw)[number]>();
  for (const call of activeCallsRaw) {
    if (!visibleAgentIds.has(call.agentId)) continue;
    if (!activeCallByAgent.has(call.agentId)) {
      activeCallByAgent.set(call.agentId, call);
    }
  }

  const assignedMap = new Map(
    assignedLeadCounts.map((r) => [r.assignedAgentId ?? "", r._count._all]),
  );

  const agentRows = agents.map((agent) => {
    const activeCall = activeCallByAgent.get(agent.id) ?? null;
    const derivedState = activeCall
      ? ("ON_CALL" as const)
      : agent.availabilityStatus === "ONLINE"
        ? ("AVAILABLE" as const)
        : agent.availabilityStatus === "ON_BREAK"
          ? ("ON_BREAK" as const)
          : ("OFFLINE" as const);

    const agBreakLogs = breakLogs.filter((b) => b.userId === agent.id);
    let breakSeconds = 0;
    for (const log of agBreakLogs) {
      if (log.endedAt) breakSeconds += log.durationSeconds;
      else breakSeconds += Math.max(0, Math.round((now.getTime() - log.startedAt.getTime()) / 1000));
    }
    const breakMinutesToday = Math.round(breakSeconds / 60);
    const adherence = computeBreakAdherence(breakMinutesToday, agent.breakAllowanceMinutes);

    const agCalls = todayCalls.filter((c) => c.agentId === agent.id);
    const agCompleted = agCalls.filter((c) => c.endedAt !== null);
    const agConnected = agCalls.filter((c) => c.connectivityDisposition === "CONNECTED");

    const agFollowUps = pendingFollowUps.filter((f) => f.assignedToId === agent.id);
    const overdueCallbacks = agFollowUps.filter((f) => f.dueAt.getTime() < now.getTime()).length;

    const timeInStateMinutes = agent.availabilityUpdatedAt
      ? Math.max(0, Math.round((now.getTime() - agent.availabilityUpdatedAt.getTime()) / 60_000))
      : 0;

    return {
      agentId: agent.id,
      name: agent.name,
      email: agent.email,
      role: agent.role,
      teams: agent.teamMemberships.map((m) => m.team),
      availabilityStatus: agent.availabilityStatus,
      derivedState,
      timeInStateMinutes,
      breakMinutesToday,
      breakAllowanceMinutes: agent.breakAllowanceMinutes,
      breakAdherencePct: adherence.pctUsed,
      breakAdherenceState: adherence.state,
      assignedLeadsCount: assignedMap.get(agent.id) ?? 0,
      maxActiveLeads: agent.maxActiveLeads,
      lastEntry: agCalls.reduce((latest,call)=> Math.max(latest,call.createdAt.getTime()),0) || null,
      completedCallsToday: agCompleted.length,
      connectedCallsToday: agConnected.length,
      talkMinutesToday: Math.round(
        agConnected.reduce((s, c) => s + c.connectedDurationSeconds, 0) / 60,
      ),
      pendingCallbacksCount: agFollowUps.length,
      overdueCallbacksCount: overdueCallbacks,
      activeCall: activeCall
        ? {
            callId: activeCall.id,
            leadId: activeCall.lead.id,
            leadCode: activeCall.lead.leadCode,
            studentName: activeCall.lead.studentName,
            courseCode: activeCall.lead.course?.code ?? null,
            campaignName: activeCall.lead.campaignName,
            callStatus: activeCall.callStatus,
            dialedNumberType: activeCall.dialedNumberType,
            provider: activeCall.provider,
            isSandbox: activeCall.isSandbox,
            startedAt: activeCall.startedAt.toISOString(),
            elapsedSeconds: Math.max(
              0,
              Math.round((now.getTime() - activeCall.startedAt.getTime()) / 1000),
            ),
          }
        : null,
    };
  });

  const activeCallsList = agentRows
    .filter((a) => a.activeCall !== null)
    .map((a) => ({
      ...a.activeCall!,
      agentId: a.agentId,
      agentName: a.name,
    }));

  const availableAgents = agentRows.filter((a) => a.derivedState === "AVAILABLE").length;
  const onCallAgents = agentRows.filter((a) => a.derivedState === "ON_CALL").length;
  const onBreakAgents = agentRows.filter((a) => a.derivedState === "ON_BREAK").length;
  const offlineAgents = agentRows.filter((a) => a.derivedState === "OFFLINE").length;

  return NextResponse.json({
    generatedAt: now.toISOString(),
    summary: {
      onlineAgents: availableAgents + onCallAgents,
      availableAgents,
      onCallAgents,
      onBreakAgents,
      offlineAgents,
      activeCallsCount: activeCallsList.length,
      completedCallsToday: agentRows.reduce((s, a) => s + a.completedCallsToday, 0),
      pendingCallbacksTotal: agentRows.reduce((s, a) => s + a.pendingCallbacksCount, 0),
    },
    options: {
      teams,
      agents: agents.map((a) => ({ id: a.id, name: a.name })),
    },
    activeCalls: activeCallsList,
    agents: agentRows,
  });
}
