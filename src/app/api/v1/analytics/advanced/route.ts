import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { startOfIstDay } from "@/lib/date-ist";
import {
  build7x24Heatmap,
  buildDayWiseCallingTrend,
  buildDurationBuckets,
  buildFollowUpAgeing,
  buildHourlyConnectRate,
  buildRepeatCallAnalysis,
  computeBreakAdherence,
  computeFirstContactSla,
} from "@/server/modules/analytics/compute-metrics";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? "30")));
  const courseId = url.searchParams.get("courseId") || undefined;
  const sourceId = url.searchParams.get("sourceId") || undefined;
  const agentId = url.searchParams.get("agentId") || undefined;
  const includeSandbox = url.searchParams.get("includeSandbox") === "true";

  const now = new Date();
  const rangeStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const startOfToday = startOfIstDay(now);

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const leadWhere: Prisma.LeadWhereInput = {
    AND: [
      scopeWhere,
      { createdAt: { gte: rangeStart } },
      ...(courseId ? [{ courseId }] : []),
      ...(sourceId ? [{ sourceId }] : []),
      ...(agentId && auth.actor.role !== "TELECALLER" ? [{ assignedAgentId: agentId }] : []),
    ],
  };

  const callWhere: Prisma.CallRecordWhereInput = {
    ...(auth.actor.role==="COUNSELLOR"?{agent:{role:{not:"SUPER_ADMIN"}}}:{}),
    startedAt: { gte: rangeStart },
    lead: leadWhere,
    ...(includeSandbox ? {} : loggedCall),
    ...(auth.actor.role === "TELECALLER" ? { agentId: auth.actor.id } : {}),
  };

  const [
    leads,
    calls,
    followUps,
    counsellingBookings,
    admissions,
    courses,
    sources,
    agents,
    todayPresenceLogs,
    todayCallsAllAgents,
    overdueTasksByAgent,
  ] = await Promise.all([
    prisma.lead.findMany({
      where: leadWhere,
      select: {
        id: true,
        stage: true,
        courseId: true,
        sourceId: true,
        campaignName: true,
        city: true,
        isDnc: true,
        assignedAt: true,
        firstContactedAt: true,
        totalCallAttempts: true,
        latestConnectivity: true,
        latestInterest: true,
      },
    }),
    prisma.callRecord.findMany({
      where: callWhere,
      select: {
        id: true,
        leadId: true,
        agentId: true,
        startedAt: true,
        connectivityDisposition: true,
        interestDisposition: true,
        whoSpoke: true,
        connectedDurationSeconds: true,
        isSandbox: true,
      },
    }),
    prisma.followUpTask.findMany({
      where: {
        lead: leadWhere,
        createdAt: { gte: rangeStart },
      },
      select: {
        status: true,
        dueAt: true,
        completedAt: true,
        rescheduleCount: true,
      },
    }),
    prisma.counsellingBooking.findMany({
      where: {
        lead: leadWhere,
        createdAt: { gte: rangeStart },
      },
      select: {
        leadId: true,
        status: true,
      },
    }),
    prisma.admissionRecord.findMany({
      where: {
        lead: leadWhere,
        enrolledAt: { gte: rangeStart },
      },
      select: {
        leadId: true,
        courseId: true,
        telecallingInfluenced: true,
        feeAmountInr: true,
      },
    }),
    prisma.course.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true } }),
    prisma.leadSource.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["TELECALLER","SUPERVISOR", "COUNSELLOR"] },
        ...(auth.actor.role === "TELECALLER" ? { id: auth.actor.id } : {}),
      },
      select: {
        id: true,
        name: true,
        role: true,
        availabilityStatus: true,
        availabilityUpdatedAt: true,
        breakAllowanceMinutes: true,
      },
      orderBy: { name: "asc" },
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
    prisma.callRecord.findMany({
      where: {
        startedAt: { gte: startOfToday },
        ...(includeSandbox ? {} : loggedCall),
      },
      select: {
        agentId: true,
        startedAt: true,
        connectivityDisposition: true,
        connectedDurationSeconds: true,
      },
      orderBy: { startedAt: "asc" },
    }),
    prisma.followUpTask.groupBy({
      by: ["assignedToId"],
      where: { status: "PENDING", dueAt: { lt: now } },
      _count: { _all: true },
    }),
  ]);

  // 1. 8-Stage Funnel with Dual Denominators
  const totalLeads = leads.length;
  const assignedCount = leads.filter((l) => l.stage !== "NEW" || l.assignedAt !== null).length;
  const attemptedCount = leads.filter((l) => l.totalCallAttempts > 0).length;
  const reachedLeadIds = new Set(
    calls.filter((c) => c.connectivityDisposition === "CONNECTED").map((c) => c.leadId),
  );
  const reachedCount = reachedLeadIds.size;
  const qualifiedCount = leads.filter((l) =>
    ["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage),
  ).length;
  const bookedLeadIds = new Set(counsellingBookings.map((b) => b.leadId));
  const attendedLeadIds = new Set(
    counsellingBookings.filter((b) => b.status === "ATTENDED").map((b) => b.leadId),
  );
  const admittedLeadIds = new Set(admissions.map((a) => a.leadId));
  const stageAdmittedCount = leads.filter((l) => l.stage === "ADMITTED").length;
  const admittedCount = Math.max(admittedLeadIds.size, stageAdmittedCount);

  const rawFunnel = [
    { key: "total", label: "Total Leads", count: totalLeads },
    { key: "assigned", label: "Assigned", count: assignedCount },
    { key: "attempted", label: "Attempted", count: attemptedCount },
    { key: "reached", label: "Unique Reached", count: reachedCount },
    { key: "qualified", label: "Qualified / Interested", count: qualifiedCount },
    {
      key: "counselling_booked",
      label: "Counselling Booked",
      count: Math.max(
        bookedLeadIds.size,
        leads.filter((l) => l.stage === "COUNSELLING_BOOKED" || l.stage === "ADMITTED").length,
      ),
    },
    { key: "counselling_attended", label: "Counselling Attended", count: attendedLeadIds.size },
    { key: "admitted", label: "Admitted", count: admittedCount },
  ];

  const funnel = rawFunnel.map((step, i) => {
    const prevCount = i === 0 ? totalLeads : rawFunnel[i - 1].count;
    return {
      ...step,
      pctOfTotal: totalLeads > 0 ? Number(((step.count / totalLeads) * 100).toFixed(1)) : 0,
      pctOfPrev: prevCount > 0 ? Number(((step.count / prevCount) * 100).toFixed(1)) : 0,
    };
  });

  // 2. Call Connectivity, Duration, Interest, WhoSpoke & 7x24 Heatmap
  const connectedCalls = calls.filter((c) => c.connectivityDisposition === "CONNECTED");
  const durationBuckets = buildDurationBuckets(
    connectedCalls.map((c) => c.connectedDurationSeconds),
  );
  const avgConnectedSeconds =
    connectedCalls.length > 0
      ? Math.round(
          connectedCalls.reduce((s, c) => s + c.connectedDurationSeconds, 0) /
            connectedCalls.length,
        )
      : 0;

  const heatmap7x24 = build7x24Heatmap(
    calls.map((c) => ({
      startedAt: c.startedAt,
      isConnected: c.connectivityDisposition === "CONNECTED",
    })),
  );

  const dayWiseCallingTrend = buildDayWiseCallingTrend(
    calls.map((c) => ({
      startedAt: c.startedAt,
      isConnected: c.connectivityDisposition === "CONNECTED",
      connectedDurationSeconds: c.connectedDurationSeconds,
    })),
    now,
    days,
  );

  const hourlyConnectRate = buildHourlyConnectRate(
    calls.map((c) => ({
      startedAt: c.startedAt,
      isConnected: c.connectivityDisposition === "CONNECTED",
    })),
  );

  const positiveInterestSet = new Set([
    "HIGHLY_INTERESTED",
    "INTERESTED",
    "WANTS_BROCHURE",
    "WANTS_DEMO",
    "WANTS_COUNSELLING",
  ]);
  const repeatCallAnalysis = buildRepeatCallAnalysis(
    calls.map((c) => ({
      leadId: c.leadId,
      startedAt: c.startedAt,
      isConnected: c.connectivityDisposition === "CONNECTED",
      isInterested: Boolean(c.interestDisposition && positiveInterestSet.has(c.interestDisposition)),
    })),
  );

  const followUpAgeing = buildFollowUpAgeing(followUps, now);

  const countBy = (items: (string | null | undefined)[]) => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (!item) continue;
      map.set(item, (map.get(item) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count);
  };

  // 3. Callback & First-Contact SLA
  const completedTasks = followUps.filter((t) => t.status === "COMPLETED");
  const onTimeTasks = completedTasks.filter(
    (t) => t.completedAt && t.completedAt.getTime() <= t.dueAt.getTime(),
  );
  const overdueTasksCount = followUps.filter(
    (t) => t.status === "PENDING" && t.dueAt.getTime() < now.getTime(),
  ).length;
  const avgReschedules =
    followUps.length > 0
      ? Number(
          (
            followUps.reduce((s, t) => s + t.rescheduleCount, 0) / followUps.length
          ).toFixed(2),
        )
      : 0;

  const firstContactSla = computeFirstContactSla(leads, 15);

  // 4. Course, Campaign, Location Drilldowns
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const sourceMap = new Map(sources.map((s) => [s.id, s]));

  const buildBreakdown = (getKey: (l: (typeof leads)[number]) => string) => {
    const groups = new Map<
      string,
      { label: string; leads: number; reached: number; interested: number; admitted: number }
    >();
    for (const l of leads) {
      const label = getKey(l);
      const entry = groups.get(label) ?? {
        label,
        leads: 0,
        reached: 0,
        interested: 0,
        admitted: 0,
      };
      entry.leads += 1;
      if (reachedLeadIds.has(l.id)) entry.reached += 1;
      if (["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage)) {
        entry.interested += 1;
      }
      if (l.stage === "ADMITTED" || admittedLeadIds.has(l.id)) entry.admitted += 1;
      groups.set(label, entry);
    }
    return Array.from(groups.values())
      .map((g) => ({
        ...g,
        yieldPct: g.leads > 0 ? Number(((g.admitted / g.leads) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.leads - a.leads);
  };

  // 5. Live Supervisor Agent Board & Break Adherence
  const overdueMap = new Map(
    overdueTasksByAgent.map((r) => [r.assignedToId, r._count._all]),
  );

  const liveAgentBoard = agents.map((agent) => {
    const breakLogs = todayPresenceLogs.filter((p) => p.userId === agent.id);
    let breakSeconds = 0;
    for (const log of breakLogs) {
      if (log.endedAt) breakSeconds += log.durationSeconds;
      else breakSeconds += Math.max(0, Math.round((now.getTime() - log.startedAt.getTime()) / 1000));
    }
    const breakMinutesToday = Math.round(breakSeconds / 60);
    const adherence = computeBreakAdherence(breakMinutesToday, agent.breakAllowanceMinutes);
    const timeInStateMinutes = agent.availabilityUpdatedAt
      ? Math.max(0, Math.round((now.getTime() - agent.availabilityUpdatedAt.getTime()) / 60_000))
      : 0;

    const agCalls = todayCallsAllAgents.filter((c) => c.agentId === agent.id);
    const agConnected = agCalls.filter((c) => c.connectivityDisposition === "CONNECTED");

    return {
      agentId: agent.id,
      name: agent.name,
      role: agent.role,
      availabilityStatus: agent.availabilityStatus,
      timeInStateMinutes,
      breakMinutesToday,
      breakAllowanceMinutes: agent.breakAllowanceMinutes,
      breakAdherencePct: adherence.pctUsed,
      breakAdherenceState: adherence.state,
      callsToday: agCalls.length,
      connectedToday: agConnected.length,
      talkMinutesToday: Math.round(
        agConnected.reduce((s, c) => s + c.connectedDurationSeconds, 0) / 60,
      ),
      firstCallAt: agCalls[0]?.startedAt.toISOString() ?? null,
      lastCallAt: agCalls[agCalls.length - 1]?.startedAt.toISOString() ?? null,
      overdueFollowUps: overdueMap.get(agent.id) ?? 0,
    };
  });

  const influencedAdmissions = admissions.filter((a) => a.telecallingInfluenced).length;
  const directAdmissions = admissions.filter((a) => !a.telecallingInfluenced).length;

  return NextResponse.json({
    filters: { days, includeSandbox, courseId: courseId ?? null, sourceId: sourceId ?? null },
    options: { courses, sources, agents: agents.map((a) => ({ id: a.id, name: a.name })) },
    summary: {
      totalLeads,
      totalCalls: calls.length,
      connectedCalls: connectedCalls.length,
      connectRatePct:
        calls.length > 0 ? Number(((connectedCalls.length / calls.length) * 100).toFixed(1)) : 0,
      avgConnectedSeconds,
      counsellingBooked: bookedLeadIds.size,
      counsellingAttended: attendedLeadIds.size,
      counsellingAttendancePct:
        bookedLeadIds.size > 0
          ? Number(((attendedLeadIds.size / bookedLeadIds.size) * 100).toFixed(1))
          : 0,
      admissionsTotal: admittedCount,
      influencedAdmissions,
      directAdmissions,
    },
    funnel,
    durationBuckets,
    heatmap7x24,
    dayWiseCallingTrend,
    hourlyConnectRate,
    repeatCallAnalysis,
    followUpAgeing,
    connectivityBreakdown: countBy(calls.map((c) => c.connectivityDisposition)),
    interestBreakdown: countBy(connectedCalls.map((c) => c.interestDisposition)),
    whoSpokeBreakdown: countBy(connectedCalls.map((c) => c.whoSpoke)),
    callbackMetrics: {
      totalFollowUps: followUps.length,
      completedCount: completedTasks.length,
      onTimeCount: onTimeTasks.length,
      onTimeRatePct:
        completedTasks.length > 0
          ? Number(((onTimeTasks.length / completedTasks.length) * 100).toFixed(1))
          : 0,
      overdueCount: overdueTasksCount,
      avgReschedules,
    },
    firstContactSla,
    coursePerformance: buildBreakdown((l) =>
      l.courseId ? (courseMap.get(l.courseId)?.code ?? "Other") : "Unspecified",
    ),
    campaignPerformance: buildBreakdown(
      (l) =>
        l.campaignName ||
        (l.sourceId ? (sourceMap.get(l.sourceId)?.name ?? "Unknown Source") : "Direct / Unattributed"),
    ),
    locationPerformance: buildBreakdown((l) => l.city?.trim() || "Unspecified"),
    liveAgentBoard,
  });
}
