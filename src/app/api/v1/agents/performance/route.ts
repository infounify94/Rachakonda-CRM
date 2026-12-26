import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { buildDayWiseCallingTrend } from "@/server/modules/analytics/compute-metrics";

export const dynamic = "force-dynamic";

const POSITIVE_INTERESTS = new Set([
  "HIGHLY_INTERESTED",
  "INTERESTED",
  "WANTS_BROCHURE",
  "WANTS_DEMO",
  "WANTS_COUNSELLING",
]);

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? "30")));
  const teamIdFilter = url.searchParams.get("teamId") || undefined;
  const includeSandbox = url.searchParams.get("includeSandbox") === "true";

  const now = new Date();
  const rangeStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  const supervisorTeams =
    auth.actor.role === "SUPERVISOR"
      ? Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]))
      : null;

  const userFilters: Prisma.UserWhereInput[] = [
    { isActive: true },
    { role: { in: ["TELECALLER", "SUPERVISOR", "COUNSELLOR"] } },
  ];
  if (auth.actor.role === "TELECALLER") {
    userFilters.push({ id: auth.actor.id });
  } else if (supervisorTeams !== null) {
    if (supervisorTeams.length === 0) {
      userFilters.push({ id: auth.actor.id });
    } else {
      userFilters.push({ teamMemberships: { some: { teamId: { in: supervisorTeams } } } });
    }
  }
  if (teamIdFilter) {
    if (supervisorTeams !== null && !supervisorTeams.includes(teamIdFilter)) {
      return NextResponse.json({ error: "FORBIDDEN", message: "Access denied for requested team" }, { status: 403 });
    }
    userFilters.push({ teamMemberships: { some: { teamId: teamIdFilter } } });
  }
  const userWhere: Prisma.UserWhereInput = { AND: userFilters };

  const [teams, agents, calls, assignedLeads, followUps, counsellingBookings, admissions] =
    await Promise.all([
      prisma.team.findMany({
        where: { isActive: true },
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
          startedAt: { gte: rangeStart },
          ...(supervisorTeams ? {lead:{assignedTeamId:{in:supervisorTeams}}} : {}),
          ...(includeSandbox ? {} : loggedCall),
          ...(auth.actor.role === "TELECALLER" ? { agentId: auth.actor.id } : {}),
        },
        select: {
          id: true,
          leadId: true,
          agentId: true,
          startedAt: true,
          connectivityDisposition: true,
          interestDisposition: true,
          connectedDurationSeconds: true,
        },
      }),
      prisma.lead.findMany({
        where: {
          assignedAgentId: { not: null },
          ...(auth.actor.role === "TELECALLER" ? { assignedAgentId: auth.actor.id } : {}),
        },
        select: {
          id: true,
          assignedAgentId: true,
          stage: true,
          latestInterest: true,
        },
      }),
      prisma.followUpTask.findMany({
        where: {
          createdAt: { gte: rangeStart },
          ...(auth.actor.role === "TELECALLER" ? { assignedToId: auth.actor.id } : {}),
        },
        select: {
          assignedToId: true,
          status: true,
          dueAt: true,
          completedAt: true,
        },
      }),
      prisma.counsellingBooking.findMany({
        where: { createdAt: { gte: rangeStart } },
        select: {
          leadId: true,
          lead: { select: { assignedAgentId: true } },
        },
      }),
      prisma.admissionRecord.findMany({
        where: { enrolledAt: { gte: rangeStart } },
        select: {
          leadId: true,
          lead: { select: { assignedAgentId: true } },
        },
      }),
    ]);

  const visibleIds = new Set(agents.map((a) => a.id));
  const filteredCalls = calls.filter((c) => visibleIds.has(c.agentId));

  const agentRows = agents.map((agent) => {
    const agCalls = filteredCalls.filter((c) => c.agentId === agent.id);
    const agConnected = agCalls.filter((c) => c.connectivityDisposition === "CONNECTED");
    const uniqueReachedIds = new Set(agConnected.map((c) => c.leadId));
    const interestedLeadIds = new Set(
      agConnected
        .filter((c) => c.interestDisposition && POSITIVE_INTERESTS.has(c.interestDisposition))
        .map((c) => c.leadId),
    );

    const agLeads = assignedLeads.filter((l) => l.assignedAgentId === agent.id);
    for (const l of agLeads) {
      if (
        ["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage) ||
        (l.latestInterest && POSITIVE_INTERESTS.has(l.latestInterest))
      ) {
        interestedLeadIds.add(l.id);
      }
    }

    const agFollowUps = followUps.filter((f) => f.assignedToId === agent.id);
    const completedFollowUps = agFollowUps.filter((f) => f.status === "COMPLETED");
    const onTimeFollowUps = completedFollowUps.filter(
      (f) => f.completedAt && f.completedAt.getTime() <= f.dueAt.getTime(),
    );

    const totalConnectedSec = agConnected.reduce((s, c) => s + c.connectedDurationSeconds, 0);
    const avgConnectedSeconds =
      agConnected.length > 0 ? Math.round(totalConnectedSec / agConnected.length) : 0;

    const agCounsellingLeads = new Set(
      counsellingBookings
        .filter((b) => b.lead.assignedAgentId === agent.id)
        .map((b) => b.leadId),
    );
    const agAdmissionLeads = new Set(
      admissions.filter((a) => a.lead.assignedAgentId === agent.id).map((a) => a.leadId),
    );

    const callsAttempted = agCalls.length;
    const connectedCount = agConnected.length;
    const uniqueReached = uniqueReachedIds.size;
    const connectionRatePct =
      callsAttempted > 0 ? Number(((connectedCount / callsAttempted) * 100).toFixed(1)) : 0;
    const callbackCompletionPct =
      agFollowUps.length > 0
        ? Number(((completedFollowUps.length / agFollowUps.length) * 100).toFixed(1))
        : 0;
    const counsellingConversionPct =
      uniqueReached > 0
        ? Number(((agCounsellingLeads.size / uniqueReached) * 100).toFixed(1))
        : 0;
    const admissionConversionPct =
      uniqueReached > 0
        ? Number(((agAdmissionLeads.size / uniqueReached) * 100).toFixed(1))
        : 0;

    return {
      agentId: agent.id,
      name: agent.name,
      email: agent.email,
      role: agent.role,
      availabilityStatus: agent.availabilityStatus,
      teams: agent.teamMemberships.map((m) => m.team),
      assignedLeadsCount: agLeads.length,
      callsAttempted,
      connectedCalls: connectedCount,
      uniqueLeadsReached: uniqueReached,
      connectionRatePct,
      interestedStudents: interestedLeadIds.size,
      callbackTotal: agFollowUps.length,
      callbackCompleted: completedFollowUps.length,
      callbackOnTime: onTimeFollowUps.length,
      callbackCompletionPct,
      avgConnectedSeconds,
      totalTalkMinutes: Math.round(totalConnectedSec / 60),
      counsellingCount: agCounsellingLeads.size,
      counsellingConversionPct,
      admissionCount: agAdmissionLeads.size,
      admissionConversionPct,
    };
  });

  agentRows.sort((a, b) => b.callsAttempted - a.callsAttempted);

  const teamRollups = teams.map((team) => {
    const members = agentRows.filter((ag) => ag.teams.some((t) => t.id === team.id));
    const attempts = members.reduce((s, m) => s + m.callsAttempted, 0);
    const connected = members.reduce((s, m) => s + m.connectedCalls, 0);
    const uniqueReached = members.reduce((s, m) => s + m.uniqueLeadsReached, 0);
    const interested = members.reduce((s, m) => s + m.interestedStudents, 0);
    const talkMinutes = members.reduce((s, m) => s + m.totalTalkMinutes, 0);
    const counsellingCount = members.reduce((s, m) => s + m.counsellingCount, 0);
    const admissionCount = members.reduce((s, m) => s + m.admissionCount, 0);

    return {
      teamId: team.id,
      teamName: team.name,
      memberCount: members.length,
      callsAttempted: attempts,
      connectedCalls: connected,
      uniqueLeadsReached: uniqueReached,
      connectionRatePct: attempts > 0 ? Number(((connected / attempts) * 100).toFixed(1)) : 0,
      interestedStudents: interested,
      totalTalkMinutes: talkMinutes,
      counsellingCount,
      admissionCount,
      admissionConversionPct:
        uniqueReached > 0 ? Number(((admissionCount / uniqueReached) * 100).toFixed(1)) : 0,
    };
  });

  const dailyTrend = buildDayWiseCallingTrend(
    filteredCalls.map((c) => ({
      startedAt: c.startedAt,
      isConnected: c.connectivityDisposition === "CONNECTED",
      connectedDurationSeconds: c.connectedDurationSeconds,
    })),
    now,
    days,
  );

  return NextResponse.json({
    filters: { days, teamId: teamIdFilter ?? null, includeSandbox },
    options: { teams },
    summary: {
      totalAgents: agentRows.length,
      totalAttempts: agentRows.reduce((s, a) => s + a.callsAttempted, 0),
      totalConnected: agentRows.reduce((s, a) => s + a.connectedCalls, 0),
      totalUniqueReached: agentRows.reduce((s, a) => s + a.uniqueLeadsReached, 0),
      totalInterested: agentRows.reduce((s, a) => s + a.interestedStudents, 0),
      totalTalkMinutes: agentRows.reduce((s, a) => s + a.totalTalkMinutes, 0),
      totalCounselling: agentRows.reduce((s, a) => s + a.counsellingCount, 0),
      totalAdmissions: agentRows.reduce((s, a) => s + a.admissionCount, 0),
    },
    agents: agentRows,
    teams: teamRollups,
    dailyTrend,
  });
}
