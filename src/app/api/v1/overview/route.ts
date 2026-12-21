import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import type { LeadStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { LEAD_STAGE_META } from "@/lib/crm-constants";
import { startOfIstDay } from "@/lib/date-ist";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

const STAGE_ORDER: LeadStage[] = [
  "NEW",
  "ASSIGNED",
  "ATTEMPTING_CONTACT",
  "QUALIFIED_INTERESTED",
  "COUNSELLING_BOOKED",
  "ADMITTED",
  "CLOSED_NOT_CONVERTED",
];

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const now = new Date();
  const startOfToday = startOfIstDay(now);
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1);
  const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

  const [
    totalLeads,
    newLeadsToday,
    stageGroups,
    pendingFirstContact,
    dncCount,
    callStats,
    uniqueStudentsReachedRows,
    followUpsOverdue,
    followUpsDueToday,
    overdueAlerts,
    agentSummaryRows,
    pendingLeadRequests,
    recent7dCalls,
    campaignLeads,
  ] = await Promise.all([
    prisma.lead.count({ where: scopeWhere }),
    prisma.lead.count({ where: { ...scopeWhere, createdAt: { gte: startOfToday } } }),
    prisma.lead.groupBy({
      by: ["stage"],
      where: scopeWhere,
      _count: { _all: true },
    }),
    prisma.lead.count({
      where: {
        ...scopeWhere,
        isDnc: false,
        firstContactedAt: null,
        stage: { in: ["NEW", "ASSIGNED"] },
      },
    }),
    prisma.lead.count({ where: { ...scopeWhere, isDnc: true } }),
    prisma.callRecord.groupBy({
      by: ["connectivityDisposition"],
      where: { ...loggedCall, lead: scopeWhere },
      _count: { _all: true },
      _sum: { connectedDurationSeconds: true },
    }),
    prisma.callRecord.findMany({
      where: {
        ...loggedCall,
        lead: scopeWhere,
        connectivityDisposition: "CONNECTED",
      },
      distinct: ["leadId"],
      select: { leadId: true },
    }),
    prisma.followUpTask.count({
      where: {
        lead: scopeWhere,
        status: "PENDING",
        dueAt: { lt: now },
      },
    }),
    prisma.followUpTask.count({
      where: {
        lead: scopeWhere,
        status: "PENDING",
        dueAt: { gte: now, lte: endOfToday },
      },
    }),
    prisma.followUpTask.findMany({
      where: {
        lead: scopeWhere,
        status: "PENDING",
        dueAt: { lt: now },
      },
      include: {
        lead: { select: { id: true, studentName: true, leadCode: true } },
        assignedTo: { select: { name: true } },
      },
      orderBy: { dueAt: "asc" },
      take: 5,
    }),
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["TELECALLER", "COUNSELLOR"] },
        ...(auth.actor.role === "TELECALLER" ? { id: auth.actor.id } : {}),
      },
      select: {
        id: true,
        name: true,
        role: true,
        maxActiveLeads: true,
        availabilityStatus: true,
        _count: {
          select: {
            assignedLeads: { where: { isDnc: false } },
            callRecords: {where:{...loggedCall,lead:scopeWhere}},
          },
        },
        callRecords: {
          where:{...loggedCall,lead:scopeWhere},
          select: {
            connectivityDisposition: true,
            connectedDurationSeconds: true,
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.leadRequest.count({ where: { status: "PENDING" } }),
    prisma.callRecord.findMany({
      where: {
        ...loggedCall,
        lead: scopeWhere,
        startedAt: { gte: sevenDaysAgo },
      },
      select: { startedAt: true, connectivityDisposition: true },
    }),
    prisma.lead.findMany({
      where: scopeWhere,
      select: {
        campaignName: true,
        stage: true,
        source: { select: { name: true } },
      },
    }),
  ]);

  const stageMap = new Map<LeadStage, number>();
  for (const row of stageGroups) {
    stageMap.set(row.stage, row._count._all);
  }

  const assignedOrLater = totalLeads - (stageMap.get("NEW") ?? 0);

  const funnel = STAGE_ORDER.map((stage) => {
    const count = stageMap.get(stage) ?? 0;
    const pctOfTotal = totalLeads > 0 ? Number(((count / totalLeads) * 100).toFixed(1)) : 0;
    const pctOfAssigned =
      assignedOrLater > 0 && stage !== "NEW"
        ? Number(((count / assignedOrLater) * 100).toFixed(1))
        : null;
    return {
      stage,
      label: LEAD_STAGE_META[stage].label,
      count,
      pctOfTotal,
      pctOfAssigned,
    };
  });

  const totalCallAttempts = callStats.reduce((sum, r) => sum + r._count._all, 0);
  const connectedCalls =
    callStats.find((r) => r.connectivityDisposition === "CONNECTED")?._count._all ?? 0;
  const totalTalkSeconds = callStats.reduce(
    (sum, r) => sum + (r._sum.connectedDurationSeconds ?? 0),
    0,
  );

  // Build 7-day calling trend
  const trendMap = new Map<string, { date: string; label: string; attempts: number; connected: number }>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(sevenDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
    trendMap.set(key, { date: key, label, attempts: 0, connected: 0 });
  }
  for (const c of recent7dCalls) {
    const key = c.startedAt.toISOString().slice(0, 10);
    const bucket = trendMap.get(key);
    if (bucket) {
      bucket.attempts += 1;
      if (c.connectivityDisposition === "CONNECTED") bucket.connected += 1;
    }
  }

  // Campaign performance summary
  const campMap = new Map<string, { name: string; leads: number; interested: number; admitted: number }>();
  for (const l of campaignLeads) {
    const name = l.campaignName || l.source?.name || "Direct / Unattributed";
    const row = campMap.get(name) ?? { name, leads: 0, interested: 0, admitted: 0 };
    row.leads += 1;
    if (["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED", "ADMITTED"].includes(l.stage)) {
      row.interested += 1;
    }
    if (l.stage === "ADMITTED") row.admitted += 1;
    campMap.set(name, row);
  }

  const teamAvailability = {
    online: agentSummaryRows.filter((a) => a.availabilityStatus === "ONLINE").length,
    onBreak: agentSummaryRows.filter((a) => a.availabilityStatus === "ON_BREAK").length,
    offline: agentSummaryRows.filter((a) => a.availabilityStatus === "OFFLINE").length,
  };

  return NextResponse.json({
    generatedAt: now.toISOString(),
    telephonyMode: "manual",
    kpis: {
      totalLeads,
      newLeadsToday,
      newLeads: stageMap.get("NEW") ?? 0,
      assignedLeads: assignedOrLater,
      pendingFirstContact,
      totalCallAttempts,
      connectedCalls,
      uniqueStudentsReached: uniqueStudentsReachedRows.length,
      totalTalkMinutes: Math.round(totalTalkSeconds / 60),
      qualifiedInterested: stageMap.get("QUALIFIED_INTERESTED") ?? 0,
      counsellingBooked: stageMap.get("COUNSELLING_BOOKED") ?? 0,
      admitted: stageMap.get("ADMITTED") ?? 0,
      dncSuppressed: dncCount,
      followUpsOverdue,
      followUpsDueToday,
      pendingLeadRequests,
    },
    callingTrend7d: Array.from(trendMap.values()),
    funnel,
    callDispositions: callStats.map((r) => ({
      disposition: r.connectivityDisposition ?? "PENDING",
      count: r._count._all,
    })),
    teamAvailability,
    overdueAlerts: overdueAlerts.map((a) => ({
      id: a.id,
      dueAt: a.dueAt.toISOString(),
      reason: a.reason,
      leadId: a.lead.id,
      studentName: a.lead.studentName,
      leadCode: a.lead.leadCode,
      agentName: a.assignedTo.name,
    })),
    campaignPerformance: Array.from(campMap.values())
      .sort((a, b) => b.leads - a.leads)
      .slice(0, 6),
    agentPerformance: agentSummaryRows.map((a) => {
      const conn = a.callRecords.filter((c) => c.connectivityDisposition === "CONNECTED").length;
      const talkMin = Math.round(
        a.callRecords.reduce((s, c) => s + c.connectedDurationSeconds, 0) / 60,
      );
      return {
        id: a.id,
        name: a.name,
        role: a.role,
        availabilityStatus: a.availabilityStatus,
        activeLeads: a._count.assignedLeads,
        maxActiveLeads: a.maxActiveLeads,
        totalCalls: a._count.callRecords,
        connectedCalls: conn,
        connectRatePct:
          a._count.callRecords > 0 ? Math.round((conn / a._count.callRecords) * 100) : 0,
        talkMinutes: talkMin,
      };
    }),
  });
}
