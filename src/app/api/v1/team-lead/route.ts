import { admissionProgress, loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const now = new Date();
  const startToday = startOfIstDay(now);
  const endToday = new Date(startToday.getTime() + 86_400_000 - 1);
  const reportDate = formatIstDateInput(now);
  const isAdmin = isAdminRole(auth.actor.role);
  const teamIds = Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]));

  const teams = await prisma.team.findMany({
    where: isAdmin ? { isActive: true } : { isActive: true, id: { in: teamIds } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const scopedTeamIds = teams.map((t) => t.id);

  const memberRows =
    scopedTeamIds.length > 0
      ? await prisma.teamMember.findMany({
          where: { teamId: { in: scopedTeamIds } },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                role: true,
                isActive: true,
                availabilityStatus: true,
                dailyCallTarget: true,
                dailyVisitTarget: true,
                preferredLanguages: true,
              },
            },
          },
        })
      : [];

  const callers = Array.from(
    new Map(
      memberRows
        .filter((m) => m.user.isActive && ["TELECALLER", "COUNSELLOR"].includes(m.user.role))
        .map((m) => [m.user.id, m.user]),
    ).values(),
  );
  const callerIds = callers.map((c) => c.id);

  const teamScope = isAdmin ? {} : { assignedTeamId: { in: scopedTeamIds } };
  const [admissions, todayCalls, pendingLockedLeads, untouchedLeads, warmLeads, overdueByCaller, notConnLeads, recentFeed, todayVisits, pendingFees, eodToday] =
    await Promise.all([
      admissionProgress(teamScope, now),
      prisma.callRecord.findMany({
        where: { ...loggedCall, lead: teamScope, agentId: { in: callerIds }, startedAt: { gte: startToday, lte: endToday } },
        select: {
          agentId: true,
          connectivityDisposition: true,
          interestDisposition: true,
          objectionTags: true,
        },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          ...teamScope,
          assignedAgentId: { in: callerIds },
          isDnc: false,
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          ...teamScope,
          assignedAgentId: { in: callerIds },
          isDnc: false,
          allowCall: true,
          latestConnectivity: null,
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          ...teamScope,
          assignedAgentId: { in: callerIds },
          isDnc: false,
          latestInterest: {
            in: [
              "HIGHLY_INTERESTED",
              "INTERESTED",
              "WANTS_BROCHURE",
              "WANTS_DEMO",
              "WANTS_COUNSELLING",
              "NEEDS_PARENT_DISCUSSION",
              "CALLBACK_REQUESTED",
            ],
          },
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.followUpTask.groupBy({
        by: ["assignedToId"],
        where: { status: "PENDING", dueAt: { lt: now }, lead: teamScope, assignedToId: { in: callerIds } },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          ...teamScope,
          assignedAgentId: { in: callerIds },
          isDnc: false,
          latestConnectivity: {
            in: ["NO_ANSWER", "BUSY", "SWITCHED_OFF", "NOT_REACHABLE", "OUT_OF_COVERAGE", "CALL_DROPPED"],
          },
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.callRecord.findMany({
        where: { ...loggedCall, lead: teamScope, agentId: { in: callerIds } },
        orderBy: { startedAt: "desc" },
        take: 15,
        include: {
          agent: { select: { id: true, name: true } },
          lead: {
            select: {
              id: true,
              leadCode: true,
              studentName: true,
              isUrgent: true,
              course: { select: { code: true } },
            },
          },
        },
      }),
      prisma.counsellingBooking.findMany({
        where: {
          scheduledAt: { gte: startToday, lte: endToday },
          lead: teamScope,
        },
        include: {
          lead: {
            select: {
              id: true,
              studentName: true,
              leadCode: true,
              course: { select: { code: true } },
            },
          },
          bookedBy: { select: { id: true, name: true } },
        },
        orderBy: { scheduledAt: "asc" },
      }),
      prisma.registrationPayment.findMany({
        where: {
          status: "PENDING_TL",
          lead: teamScope,
        },
        include: {
          lead: { select: { id: true, studentName: true, leadCode: true, course: { select: { code: true } } } },
          uploadedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.eodReport.findMany({
        where: { reportDate, userId: { in: [auth.actor.id, ...callerIds] } },
        select: { userId: true, status: true, callsMade: true, visitsBooked: true, feesUploadedInr: true },
      }),
    ]);

  const lockedMap = new Map(pendingLockedLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const untouchedMap = new Map(untouchedLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const warmMap = new Map(warmLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const overdueMap = new Map(overdueByCaller.map((l) => [l.assignedToId ?? "", l._count._all]));
  const notConnMap = new Map(notConnLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const eodMap = new Map(eodToday.map((e) => [e.userId, e]));

  const callerScorecards = callers.map((c) => {
    const cCalls = todayCalls.filter((x) => x.agentId === c.id);
    const connected = cCalls.filter((x) => x.connectivityDisposition === "CONNECTED").length;
    const interested = cCalls.filter(
      (x) =>
        x.interestDisposition &&
        ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_BROCHURE", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
          x.interestDisposition,
        ),
    ).length;
    const untouched = untouchedMap.get(c.id) ?? 0;
    const warm = warmMap.get(c.id) ?? 0;
    const overdue = overdueMap.get(c.id) ?? 0;
    const notConnected = notConnMap.get(c.id) ?? 0;
    return {
      id: c.id,
      name: c.name,
      role: c.role,
      availabilityStatus: c.availabilityStatus,
      admissionsToday: admissions.byOwner.get(c.id) ?? 0,
      dailyCallTarget: c.dailyCallTarget,
      callsToday: cCalls.length,
      connectedToday: connected,
      connectRatePct: cCalls.length > 0 ? Math.round((connected / cCalls.length) * 100) : 0,
      interestedToday: interested,
      lockedPendingLeads: lockedMap.get(c.id) ?? 0,
      untouched,
      warm,
      overdue,
      notConnected,
      idleWithWork: cCalls.length === 0 && untouched + warm + overdue > 0,
      eodSubmitted: eodMap.has(c.id),
      eodStatus: eodMap.get(c.id)?.status ?? null,
    };
  });

  // Daily Objection Counter
  const objCounts = new Map<string, number>();
  for (const call of todayCalls) {
    for (const tag of call.objectionTags) {
      objCounts.set(tag, (objCounts.get(tag) ?? 0) + 1);
    }
  }
  const objections = Array.from(objCounts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);

  const overdueCallbacksCount = await prisma.followUpTask.count({
    where: {
      status: "PENDING",
      dueAt: { lt: now },
      lead: teamScope,
      assignedToId: { in: callerIds },
    },
  });

  return NextResponse.json({
    reportDate,
    teams,
    summary: {
      admissionsToday: admissions.total,
      callerCount: callers.length,
      callsToday: todayCalls.length,
      connectedToday: todayCalls.filter((c) => c.connectivityDisposition === "CONNECTED").length,
      visitsToday: todayVisits.length,
      pendingFeePreChecks: pendingFees.length,
      overdueCallbacksCount,
      tlEodSubmitted: eodMap.has(auth.actor.id),
    },
    callers: callerScorecards,
    liveFeed: recentFeed.map((r) => ({
      id: r.id,
      leadId: r.lead.id,
      leadCode: r.lead.leadCode,
      studentName: r.lead.studentName,
      courseCode: r.lead.course?.code ?? null,
      isUrgent: r.lead.isUrgent,
      agentName: r.agent.name,
      connectivity: r.connectivityDisposition,
      interest: r.interestDisposition,
      objectionTags: r.objectionTags,
      notes: r.agentNotes,
      startedAt: r.startedAt.toISOString(),
    })),
    todayVisits: todayVisits.map((v) => ({
      id: v.id,
      leadId: v.lead.id,
      studentName: v.lead.studentName,
      leadCode: v.lead.leadCode,
      courseCode: v.lead.course?.code ?? null,
      scheduledAt: v.scheduledAt.toISOString(),
      centreName: v.centreName ?? "Main Campus",
      status: v.status,
      bookedByName: v.bookedBy.name,
    })),
    pendingFees: pendingFees.map((p) => ({
      id: p.id,
      leadId: p.lead.id,
      studentName: p.lead.studentName,
      leadCode: p.lead.leadCode,
      courseCode: p.lead.course?.code ?? null,
      amountInr: p.amountInr,
      utrReference: p.utrReference,
      uploadedByName: p.uploadedBy.name,
      hasReceiptFile: Boolean(p.receiptStoragePath),
      createdAt: p.createdAt.toISOString(),
    })),
    objections,
  });
}
