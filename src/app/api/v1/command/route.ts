import { admissionProgress, loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  if (!isAdminRole(auth.actor.role)) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Admin Manager or Super Admin access required" },
      { status: 403 },
    );
  }

  const now = new Date();
  const startToday = startOfIstDay(now);
  const reportDate = formatIstDateInput(now);

  const [
    admissions,
    teams,
    totalLeads,
    unassignedLeads,
    callsAll,
    visitsAll,
    payments,
    reschedulesRedFlags,
    overdueHotCallbacks,
    tlEodReports,
    urgentCount,
  ] = await Promise.all([
    admissionProgress({}, now),
    prisma.team.findMany({
      where: { isActive: true },
      include: {
        leadUser: { select: { id: true, name: true, email: true } },
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                role: true,
                isActive: true,
                availabilityStatus: true,
                dailyCallTarget: true,
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.lead.count({ where: { isDnc: false } }),
    prisma.lead.count({ where: { assignedAgentId: null, isDnc: false, stage: "NEW" } }),
    prisma.callRecord.findMany({
      where: { startedAt: { gte: startToday }, ...loggedCall },
      select: { startedAt: true, agentId: true, connectivityDisposition: true, interestDisposition: true, objectionTags: true },
    }),
    prisma.counsellingBooking.findMany({
      select: { status: true, bookedById: true, scheduledAt: true },
    }),
    prisma.registrationPayment.findMany({
      include: {
        lead: { select: { id: true, leadCode: true, studentName: true, course: { select: { code: true } } } },
        uploadedBy: { select: { id: true, name: true } },
        tlReviewedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.followUpTask.count({ where: { status: "PENDING", rescheduleCount: { gte: 2 } } }),
    prisma.followUpTask.count({ where: { status: "PENDING", dueAt: { lt: now } } }),
    prisma.eodReport.findMany({
      where: { reportDate },
      include: {
        user: { select: { id: true, name: true, role: true } },
        team: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.lead.count({ where: { isUrgent: true, isDnc: false, stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] } } }),
  ]);

  const tlEodSet = new Set(tlEodReports.filter((e) => e.roleScope === "TEAM_LEAD").map((e) => e.teamId));

  const interested = (c: (typeof callsAll)[number]) =>
    ["INTERESTED","HIGHLY_INTERESTED","WANTS_DEMO","WANTS_BROCHURE","WANTS_COUNSELLING"].includes(c.interestDisposition ?? "");
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, attempts: 0, connected: 0 }));
  for (const call of callsAll) {
    const slot = hours[Math.floor((call.startedAt.getTime() - startToday.getTime()) / 3600000)];
    if (!slot) continue;
    slot.attempts++;
    if (call.connectivityDisposition === "CONNECTED") slot.connected++;
  }
  // Build Hierarchy: Team Lead -> Callers
  const hierarchy = teams.map((team) => {
    const callers = team.members
      .map((m) => m.user)
      .filter((u) => u.isActive && ["TELECALLER", "SUPERVISOR", "COUNSELLOR"].includes(u.role));

    const callerRows = callers.map((c) => {
      const cCalls = callsAll.filter((x) => x.agentId === c.id);
      const connected = cCalls.filter((x) => x.connectivityDisposition === "CONNECTED").length;
      const visits = visitsAll.filter((v) => v.bookedById === c.id).length;
      return {
        id: c.id,
        target: c.dailyCallTarget,
        admissionsToday: admissions.byOwner.get(c.id) ?? 0,
        interested: cCalls.filter(interested).length,
        name: c.name,
        role: c.role,
        availabilityStatus: c.availabilityStatus,
        callsToday: cCalls.length,
        connectedToday: connected,
        connectRatePct: cCalls.length > 0 ? Math.round((connected / cCalls.length) * 100) : 0,
        visitsBooked: visits,
      };
    });

    const callsToday = callerRows.reduce((s, r) => s + r.callsToday, 0);
    const connectedToday = callerRows.reduce((s, r) => s + r.connectedToday, 0);
    const visitsBooked = callerRows.reduce((s, r) => s + r.visitsBooked, 0);

    return {
      teamId: team.id,
      teamName: team.name,
      teamLead: team.leadUser,
      callerCount: callers.length,
      callsToday,
      connectedToday,
      connectRatePct: callsToday > 0 ? Math.round((connectedToday / callsToday) * 100) : 0,
      visitsBooked,
      eodSubmitted: tlEodSet.has(team.id),
      callers: callerRows,
    };
  });

  // Objections across org today (or all recent if today empty)
  const objCounts = new Map<string, number>();
  for (const c of callsAll) {
    for (const tag of c.objectionTags) {
      objCounts.set(tag, (objCounts.get(tag) ?? 0) + 1);
    }
  }
  const objections = Array.from(objCounts.entries())
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);

  const visitsBookedTotal = visitsAll.length;
  const visitAttendedTotal = visitsAll.filter((v) => v.status === "ATTENDED").length;
  const visitNoShowTotal = visitsAll.filter((v) => v.status === "NO_SHOW").length;

  const tlVerifiedFees = payments.filter((p) => p.status === "TL_VERIFIED");
  const pendingTlFees = payments.filter((p) => p.status === "PENDING_TL");
  const approvedFees = payments.filter((p) => p.status === "ADMIN_APPROVED");

  return NextResponse.json({
    reportDate,
    hours,
    summary: {
      interestedToday: callsAll.filter(interested).length,
      admissionsToday: admissions.total,
      teamsCount: teams.length,
      callersCount: hierarchy.reduce((s, t) => s + t.callerCount, 0),
      totalLeads,
      unassignedLeads,
      urgentHotLeads: urgentCount,
      callsToday: callsAll.length,
      connectedToday: callsAll.filter((c) => c.connectivityDisposition === "CONNECTED").length,
      visitsBookedTotal,
      visitAttendedTotal,
      visitNoShowTotal,
      showUpRatePct:
        visitAttendedTotal + visitNoShowTotal > 0
          ? Math.round((visitAttendedTotal / (visitAttendedTotal + visitNoShowTotal)) * 100)
          : 0,
      approvedFeesInr: approvedFees.reduce((s, p) => s + p.amountInr, 0),
      approvedFeesCount: approvedFees.length,
      awaitingAdminApprovalCount: tlVerifiedFees.length,
      awaitingTlPreCheckCount: pendingTlFees.length,
      overdueHotCallbacks,
      frequentReschedules: reschedulesRedFlags,
      tlEodSubmittedCount: teams.filter((t) => tlEodSet.has(t.id)).length,
    },
    hierarchy,
    adminFeeQueue: [...tlVerifiedFees, ...pendingTlFees].slice(0, 15).map((p) => ({
      id: p.id,
      leadId: p.lead.id,
      leadCode: p.lead.leadCode,
      studentName: p.lead.studentName,
      courseCode: p.lead.course?.code ?? null,
      amountInr: p.amountInr,
      utrReference: p.utrReference,
      status: p.status,
      uploadedByName: p.uploadedBy.name,
      tlReviewedByName: p.tlReviewedBy?.name ?? null,
      hasReceiptFile: Boolean(p.receiptStoragePath),
      createdAt: p.createdAt.toISOString(),
    })),
    objections,
    eodReports: tlEodReports,
  });
}
