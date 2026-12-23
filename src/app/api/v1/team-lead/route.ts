import { admissionProgress, loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

function parseIstDate(raw: string | null, fallback: Date): Date {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return startOfIstDay(fallback);
  const d = new Date(`${raw}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? startOfIstDay(fallback) : startOfIstDay(d);
}

function readMeta(raw: Prisma.JsonValue | null): { timingSource?: string; ringingSeconds?: number } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as { timingSource?: string; ringingSeconds?: number };
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const now = new Date();
  const todayIst = startOfIstDay(now);
  const rangeStart = parseIstDate(url.searchParams.get("from"), todayIst);
  const rawEnd = parseIstDate(url.searchParams.get("to"), rangeStart);
  const rangeEndDay = rawEnd < rangeStart ? rangeStart : rawEnd;
  const spanDays = Math.min(92, Math.floor((rangeEndDay.getTime() - rangeStart.getTime()) / 86_400_000) + 1);
  const rangeEnd = new Date(rangeStart.getTime() + spanDays * 86_400_000 - 1);
  const reportDate = formatIstDateInput(rangeStart);
  const reportToDate = formatIstDateInput(rangeEndDay);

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

  // Include Telecallers, Counsellors, and active Supervisors in the scoped teams so TL calls are never hidden
  const memberUsers = Array.from(
    new Map(
      memberRows
        .filter((m) => m.user.isActive && ["TELECALLER", "COUNSELLOR", "SUPERVISOR"].includes(m.user.role))
        .map((m) => [m.user.id, m.user]),
    ).values(),
  );
  const memberIds = memberUsers.map((c) => c.id);
  const teamScope: Prisma.LeadWhereInput = isAdmin ? {} : { assignedTeamId: { in: scopedTeamIds } };

  // Include calls made by any team member OR on any team lead (even if lead was later reassigned)
  const callScopeWhere: Prisma.CallRecordWhereInput = isAdmin
    ? { ...loggedCall, startedAt: { gte: rangeStart, lte: rangeEnd } }
    : {
        ...loggedCall,
        startedAt: { gte: rangeStart, lte: rangeEnd },
        OR: [
          ...(memberIds.length > 0 ? [{ agentId: { in: memberIds } }] : []),
          { lead: teamScope },
        ],
      };

  const feedScopeWhere: Prisma.CallRecordWhereInput = isAdmin
    ? { ...loggedCall }
    : {
        ...loggedCall,
        OR: [
          ...(memberIds.length > 0 ? [{ agentId: { in: memberIds } }] : []),
          { lead: teamScope },
        ],
      };

  const [
    admissions,
    rangeCalls,
    pendingLockedLeads,
    untouchedLeads,
    warmLeads,
    overdueByCaller,
    notConnLeads,
    recentFeed,
    todayVisits,
    pendingFees,
    eodToday,
  ] = await Promise.all([
    admissionProgress(teamScope, now),
    prisma.callRecord.findMany({
      where: callScopeWhere,
      select: {
        agentId: true,
        connectivityDisposition: true,
        interestDisposition: true,
        connectedDurationSeconds: true,
        objectionTags: true,
        rawProviderPayload: true,
      },
    }),
    prisma.lead.groupBy({
      by: ["assignedAgentId"],
      where: {
        ...teamScope,
        assignedAgentId: { in: memberIds },
        isDnc: false,
        stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
      },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["assignedAgentId"],
      where: {
        ...teamScope,
        assignedAgentId: { in: memberIds },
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
        assignedAgentId: { in: memberIds },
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
      where: { status: "PENDING", dueAt: { lt: now }, lead: teamScope, assignedToId: { in: memberIds } },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ["assignedAgentId"],
      where: {
        ...teamScope,
        assignedAgentId: { in: memberIds },
        isDnc: false,
        latestConnectivity: {
          in: ["NO_ANSWER", "BUSY", "SWITCHED_OFF", "NOT_REACHABLE", "OUT_OF_COVERAGE", "CALL_DROPPED"],
        },
        stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
      },
      _count: { _all: true },
    }),
    prisma.callRecord.findMany({
      where: feedScopeWhere,
      orderBy: { startedAt: "desc" },
      take: 20,
      include: {
        agent: { select: { id: true, name: true, role: true } },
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
        scheduledAt: { gte: rangeStart, lte: rangeEnd },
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
      where: { reportDate: formatIstDateInput(now), userId: { in: [auth.actor.id, ...memberIds] } },
      select: { userId: true, status: true, callsMade: true, visitsBooked: true, feesUploadedInr: true },
    }),
  ]);

  const lockedMap = new Map(pendingLockedLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const untouchedMap = new Map(untouchedLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const warmMap = new Map(warmLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const overdueMap = new Map(overdueByCaller.map((l) => [l.assignedToId ?? "", l._count._all]));
  const notConnMap = new Map(notConnLeads.map((l) => [l.assignedAgentId ?? "", l._count._all]));
  const eodMap = new Map(eodToday.map((e) => [e.userId, e]));

  // Keep Telecallers/Counsellors always visible; show Supervisors only if they made calls in range or hold leads
  const callers = memberUsers.filter((c) => {
    if (c.role !== "SUPERVISOR") return true;
    return rangeCalls.some((x) => x.agentId === c.id) || (lockedMap.get(c.id) ?? 0) > 0;
  });

  const callerScorecards = callers.map((c) => {
    const cCalls = rangeCalls.filter((x) => x.agentId === c.id);
    const connected = cCalls.filter((x) => x.connectivityDisposition === "CONNECTED");
    const interested = cCalls.filter(
      (x) =>
        x.interestDisposition &&
        ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_BROCHURE", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
          x.interestDisposition,
        ),
    ).length;
    const talkSeconds = connected.reduce((s, x) => s + (x.connectedDurationSeconds ?? 0), 0);
    const ringingSeconds = cCalls.reduce((s, x) => {
      const m = readMeta(x.rawProviderPayload);
      return s + (typeof m.ringingSeconds === "number" ? m.ringingSeconds : 0);
    }, 0);
    const androidCount = cCalls.filter((x) => readMeta(x.rawProviderPayload).timingSource === "ANDROID_LOG").length;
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
      dailyCallTarget: c.dailyCallTarget * spanDays,
      callsToday: cCalls.length,
      connectedToday: connected.length,
      connectRatePct: cCalls.length > 0 ? Math.round((connected.length / cCalls.length) * 100) : 0,
      interestedToday: interested,
      talkSeconds,
      ringingSeconds,
      avgTalkSeconds: connected.length > 0 ? Math.round(talkSeconds / connected.length) : 0,
      autoLogPct: cCalls.length > 0 ? Math.round((androidCount / cCalls.length) * 100) : 0,
      lockedPendingLeads: lockedMap.get(c.id) ?? 0,
      untouched,
      warm,
      overdue,
      notConnected,
      idleWithWork:
        ["TELECALLER", "COUNSELLOR"].includes(c.role) &&
        cCalls.length === 0 &&
        untouched + warm + overdue > 0,
      eodSubmitted: eodMap.has(c.id),
      eodStatus: eodMap.get(c.id)?.status ?? null,
    };
  });

  const objCounts = new Map<string, number>();
  for (const call of rangeCalls) {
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
      assignedToId: { in: memberIds },
    },
  });

  const totalTalkSeconds = rangeCalls
    .filter((c) => c.connectivityDisposition === "CONNECTED")
    .reduce((s, c) => s + (c.connectedDurationSeconds ?? 0), 0);
  const totalRingingSeconds = rangeCalls.reduce((s, c) => {
    const m = readMeta(c.rawProviderPayload);
    return s + (typeof m.ringingSeconds === "number" ? m.ringingSeconds : 0);
  }, 0);

  return NextResponse.json({
    reportDate,
    reportToDate,
    spanDays,
    teams,
    assignableCallers: memberUsers
      .filter((u) => ["TELECALLER", "COUNSELLOR"].includes(u.role))
      .map((u) => ({ id: u.id, name: u.name, role: u.role })),
    summary: {
      admissionsToday: admissions.total,
      callerCount: memberUsers.filter((u) => u.role === "TELECALLER").length,
      callsToday: rangeCalls.length,
      connectedToday: rangeCalls.filter((c) => c.connectivityDisposition === "CONNECTED").length,
      talkSeconds: totalTalkSeconds,
      ringingSeconds: totalRingingSeconds,
      visitsToday: todayVisits.length,
      pendingFeePreChecks: pendingFees.length,
      overdueCallbacksCount,
      tlEodSubmitted: eodMap.has(auth.actor.id),
    },
    callers: callerScorecards,
    liveFeed: recentFeed.map((r) => {
      const m = readMeta(r.rawProviderPayload);
      return {
        id: r.id,
        leadId: r.lead.id,
        leadCode: r.lead.leadCode,
        studentName: r.lead.studentName,
        courseCode: r.lead.course?.code ?? null,
        isUrgent: r.lead.isUrgent,
        agentName: r.agent.name,
        agentRole: r.agent.role,
        connectivity: r.connectivityDisposition,
        interest: r.interestDisposition,
        talkSeconds: r.connectedDurationSeconds ?? 0,
        ringingSeconds: typeof m.ringingSeconds === "number" ? m.ringingSeconds : 0,
        timingSource: m.timingSource ?? "MANUAL",
        objectionTags: r.objectionTags,
        notes: r.agentNotes,
        startedAt: r.startedAt.toISOString(),
      };
    }),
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
