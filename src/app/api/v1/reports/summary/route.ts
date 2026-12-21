import {credits,byAgent} from "@/server/modules/admissions/revenue";
import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasPermission, isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const allowed = isAdminRole(auth.actor.role) || auth.actor.role === "SUPERVISOR" || auth.actor.role === "AUDITOR";
  if (!allowed) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Reports are restricted to Team Leads and Management" },
      { status: 403 },
    );
  }

  const todayStart = startOfIstDay();
  const reportDate = formatIstDateInput();
  const isTl = auth.actor.role === "SUPERVISOR";
  const teamPool = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));

  const staffWhere = isTl
    ? {
        role: "TELECALLER" as const,
        isActive: true,
        ...(teamPool.length > 0 ? { teamMemberships: { some: { teamId: { in: teamPool } } } } : { id: auth.actor.id }),
      }
    : {
        role: { in: ["TELECALLER" as const, "SUPERVISOR" as const, "COUNSELLOR" as const] },
        isActive: true,
      };

  const leadScope = isTl ? { assignedTeamId: { in: teamPool } } : {};

  const [staff, leads, callsToday, presenceToday, visitsAttended, approvedPayments, admissions] =
    await Promise.all([
      prisma.user.findMany({
        where: staffWhere,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          lastLoginAt: true,
          availabilityStatus: true,
          dailyCallTarget: true,
          incentivePerVisitInr: true,
          incentivePerAdmissionInr: true,
          teamMemberships: { select: { team: { select: { name: true } } }, take: 1 },
        },
        orderBy: { name: "asc" },
      }),
      prisma.lead.findMany({
        where: leadScope,
        select: {
          district: true,
          city: true,
          coachingType: true,
          stage: true,
          course: { select: { code: true } },
        },
      }),
      prisma.callRecord.groupBy({
        by: ["agentId", "connectivityDisposition"],
        where: { ...loggedCall, lead:leadScope, startedAt: { gte: todayStart } },
        _count: { id: true },
      }),
      prisma.agentPresenceLog.findMany({
        where: { startedAt: { gte: todayStart } },
        select: { userId: true, status: true, durationSeconds: true, startedAt: true },
      }),
      prisma.counsellingBooking.groupBy({
        by: ["bookedById"],
        where: { lead:leadScope, status: "ATTENDED" },
        _count: { id: true },
      }),
      credits(isTl ? teamPool : undefined),
      prisma.admissionRecord.count({ where: leadScope.assignedTeamId ? { lead: leadScope } : {} }),
    ]);

  // District rollup
  const districtMap = new Map<string, { district: string; total: number; interested: number; admitted: number }>();
  const courseMap = new Map<string, { course: string; total: number; free: number; paid: number; admitted: number }>();

  for (const l of leads) {
    const dist = (l.district ?? l.city ?? "Unspecified").trim() || "Unspecified";
    const dRow = districtMap.get(dist) ?? { district: dist, total: 0, interested: 0, admitted: 0 };
    dRow.total += 1;
    if (l.stage === "QUALIFIED_INTERESTED" || l.stage === "COUNSELLING_BOOKED") dRow.interested += 1;
    if (l.stage === "ADMITTED") dRow.admitted += 1;
    districtMap.set(dist, dRow);

    const course = l.course?.code ?? "General";
    const cRow = courseMap.get(course) ?? { course, total: 0, free: 0, paid: 0, admitted: 0 };
    cRow.total += 1;
    if (l.coachingType === "FREE") cRow.free += 1;
    else if (l.coachingType === "PAID") cRow.paid += 1;
    if (l.stage === "ADMITTED") cRow.admitted += 1;
    courseMap.set(course, cRow);
  }

  // Per-staff attendance & incentives
  const visitMap = new Map(visitsAttended.map((v) => [v.bookedById, v._count.id]));
  const credited=byAgent(approvedPayments);

  const staffRows = staff.map((u) => {
    const uCalls = callsToday.filter((c) => c.agentId === u.id);
    const totalCallsToday = uCalls.reduce((s, c) => s + c._count.id, 0);
    const connectedCallsToday = uCalls
      .filter((c) => c.connectivityDisposition === "CONNECTED")
      .reduce((s, c) => s + c._count.id, 0);

    const uLogs = presenceToday.filter((p) => p.userId === u.id);
    const firstSeenAt = uLogs.length > 0 ? uLogs.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())[0].startedAt : u.lastLoginAt;
    const breakSeconds = uLogs
      .filter((p) => p.status === "ON_BREAK")
      .reduce((s, p) => s + p.durationSeconds, 0);
    const onlineSeconds = uLogs
      .filter((p) => p.status === "ONLINE")
      .reduce((s, p) => s + p.durationSeconds, 0);

    const visits = visitMap.get(u.id) ?? 0;
    const approvedRegs = credited.get(u.id)?.enrolled ?? 0;
    const approvedFeeTotalInr = credited.get(u.id)?.revenue ?? 0;
    const estimatedIncentiveInr =
      visits * u.incentivePerVisitInr + approvedRegs * u.incentivePerAdmissionInr;

    return {
      id: u.id,
      name: u.name,
      role: u.role,
      teamName: u.teamMemberships[0]?.team.name ?? "—",
      availabilityStatus: u.availabilityStatus,
      firstSeenAt: firstSeenAt ? firstSeenAt.toISOString() : null,
      callsToday: totalCallsToday,
      connectedToday: connectedCallsToday,
      dailyCallTarget: u.dailyCallTarget,
      onlineMinutes: Math.round(onlineSeconds / 60),
      breakMinutes: Math.round(breakSeconds / 60),
      attendedVisits: visits,
      approvedRegs,
      approvedFeeTotalInr,
      incentivePerVisitInr: u.incentivePerVisitInr,
      incentivePerAdmissionInr: u.incentivePerAdmissionInr,
      estimatedIncentiveInr,
    };
  });

  return NextResponse.json({
    reportDate,
    canExport: hasPermission(auth.actor.role, "leads:export"),
    totalLeads: leads.length,
    totalAdmissions: admissions,
    districtBreakdown: Array.from(districtMap.values()).sort((a, b) => b.total - a.total).slice(0, 20),
    courseBreakdown: Array.from(courseMap.values()).sort((a, b) => b.total - a.total),
    staffRows,
  });
}
