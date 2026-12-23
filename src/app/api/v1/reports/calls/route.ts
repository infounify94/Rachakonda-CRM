import { loggedCall } from "@/server/modules/admissions/progress";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { NextResponse } from "next/server";
import type { ConnectivityDisposition, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatPhoneDisplay } from "@/lib/phone";
import { buildLeadScopeWhere, hasPermission, isAdminRole, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

type CallMeta = {
  timingSource?: string;
  observedEnd?: boolean;
  ringingSeconds?: number;
  fallbackReason?: string;
};

function readMeta(raw: Prisma.JsonValue | null): CallMeta {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as unknown as CallMeta;
}

function parseIstDate(raw: string | null, fallback: Date): Date {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return startOfIstDay(fallback);
  const d = new Date(`${raw}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? startOfIstDay(fallback) : startOfIstDay(d);
}

const POSITIVE_INTERESTS = [
  "HIGHLY_INTERESTED",
  "INTERESTED",
  "WANTS_DEMO",
  "WANTS_BROCHURE",
  "WANTS_COUNSELLING",
] as const;

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date");
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const agentId = url.searchParams.get("agentId");
  const connectivity = url.searchParams.get("connectivity") as ConnectivityDisposition | null;
  const sourceFilter = url.searchParams.get("source"); // android | fallback
  const shortOnly = url.searchParams.get("short") === "1";

  const todayIst = startOfIstDay(new Date());
  const rangeStart = parseIstDate(fromParam ?? dateParam, todayIst);
  const rawEnd = parseIstDate(toParam ?? dateParam, rangeStart);
  // Clamp range to max 92 days (safe on shared Oracle VM)
  const rangeEndDay = rawEnd < rangeStart ? rangeStart : rawEnd;
  const spanDays = Math.min(92, Math.floor((rangeEndDay.getTime() - rangeStart.getTime()) / 86400000) + 1);
  const effectiveEnd = new Date(rangeStart.getTime() + spanDays * 86400000 - 1);
  const isSingleDay = spanDays === 1;

  const page = Math.max(1, Math.min(100000, parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const pageSize = 50;

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const isTelecaller = auth.actor.role === "TELECALLER";
  const isTl = auth.actor.role === "SUPERVISOR";
  const teamPool = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));

  const allowedUserIdsWhere: Prisma.UserWhereInput = {
    isActive: true,
    role: { in: ["TELECALLER", "SUPERVISOR", "COUNSELLOR"] },
    ...(isTl
      ? {
          OR: [
            { id: auth.actor.id },
            ...(teamPool.length > 0 ? [{ teamMemberships: { some: { teamId: { in: teamPool } } } }] : []),
          ],
        }
      : {}),
    ...(isTelecaller ? { id: auth.actor.id } : {}),
  };

  const targetAgentId = isTelecaller ? auth.actor.id : agentId || undefined;

  const baseCallWhere: Prisma.CallRecordWhereInput = {
    ...loggedCall,
    startedAt: { gte: rangeStart, lte: effectiveEnd },
    lead: scopeWhere,
    ...(isTelecaller ? { agentId: auth.actor.id } : {}),
  };

  const callWhere: Prisma.CallRecordWhereInput = {
    ...baseCallWhere,
    ...(targetAgentId ? { agentId: targetAgentId } : {}),
    ...(url.searchParams.get("positive") === "1"
      ? { interestDisposition: { in: [...POSITIVE_INTERESTS] } }
      : {}),
    ...(connectivity ? { connectivityDisposition: connectivity } : {}),
    ...(shortOnly ? { connectivityDisposition: "CONNECTED", connectedDurationSeconds: { lt: 10 } } : {}),
    ...(sourceFilter === "android"
      ? { rawProviderPayload: { path: ["timingSource"], equals: "ANDROID_LOG" } }
      : sourceFilter === "fallback"
        ? {
            NOT: { rawProviderPayload: { path: ["timingSource"], equals: "ANDROID_LOG" } },
          }
        : {}),
  };

  const activityUserFilter = targetAgentId
    ? { id: targetAgentId }
    : isTelecaller
      ? { id: auth.actor.id }
      : isTl && teamPool.length > 0
        ? {
            OR: [
              { id: auth.actor.id },
              { teamMemberships: { some: { teamId: { in: teamPool } } } },
            ],
          }
        : undefined;

  const [agents, rangeCalls, recentCalls, presenceLogs, visits, payments, eods, formLeads] =
    await Promise.all([
      prisma.user.findMany({
        where: allowedUserIdsWhere,
        select: { id: true, name: true, role: true, availabilityStatus: true },
        orderBy: [{ role: "asc" }, { name: "asc" }],
      }),
      prisma.callRecord.findMany({
        where: baseCallWhere,
        select: {
          agentId: true,
          startedAt: true,
          endedAt: true,
          connectivityDisposition: true,
          interestDisposition: true,
          connectedDurationSeconds: true,
          rawProviderPayload: true,
        },
        orderBy: { startedAt: "asc" },
      }),
      prisma.callRecord.findMany({
        where: callWhere,
        include: {
          agent: { select: { id: true, name: true, role: true } },
          lead: {
            select: {
              id: true,
              leadCode: true,
              studentName: true,
              primaryPhoneE164: true,
              course: { select: { code: true } },
            },
          },
        },
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize + 1,
      }),
      prisma.agentPresenceLog.findMany({
        where: {
          startedAt: { gte: rangeStart, lte: effectiveEnd },
          ...(activityUserFilter ? { user: activityUserFilter } : {}),
        },
        select: { userId: true, status: true, durationSeconds: true },
      }),
      prisma.counsellingBooking.findMany({
        where: {
          createdAt: { gte: rangeStart, lte: effectiveEnd },
          lead: scopeWhere,
          ...(activityUserFilter ? { bookedBy: activityUserFilter } : {}),
        },
        select: {
          id: true,
          createdAt: true,
          scheduledAt: true,
          status: true,
          centreName: true,
          lead: { select: { id: true, studentName: true } },
          bookedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.registrationPayment.findMany({
        where: {
          createdAt: { gte: rangeStart, lte: effectiveEnd },
          lead: scopeWhere,
          ...(activityUserFilter ? { uploadedBy: activityUserFilter } : {}),
        },
        select: {
          id: true,
          createdAt: true,
          amountInr: true,
          status: true,
          lead: { select: { id: true, studentName: true } },
          uploadedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.eodReport.findMany({
        where: {
          reportDate: { gte: formatIstDateInput(rangeStart), lte: formatIstDateInput(rangeEndDay) },
          ...(activityUserFilter ? { user: activityUserFilter } : {}),
        },
        select: {
          id: true,
          reportDate: true,
          createdAt: true,
          callsMade: true,
          visitsBooked: true,
          status: true,
          user: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.lead.findMany({
        where: {
          AND: [
            scopeWhere,
            {
              admissionFormSubmittedAt: { gte: rangeStart, lte: effectiveEnd },
              ...(targetAgentId ? { assignedAgentId: targetAgentId } : {}),
            },
          ],
        },
        select: {
          id: true,
          studentName: true,
          applicationNo: true,
          admissionFormSubmittedAt: true,
          assignedAgent: { select: { name: true } },
        },
        orderBy: { admissionFormSubmittedAt: "desc" },
        take: 40,
      }),
    ]);

  const hours = Array.from({ length: 13 }, (_, i) => i + 8); // 08:00 to 20:00

  const hourlyMatrix = agents.map((agent) => {
    const mine = rangeCalls.filter((c) => c.agentId === agent.id);
    const buckets: Record<number, { total: number; connected: number }> = {};
    for (const h of hours) buckets[h] = { total: 0, connected: 0 };

    let connected = 0;
    let interested = 0;
    let talkSeconds = 0;
    let ringingSeconds = 0;
    let androidVerifiedCount = 0;
    let fallbackCount = 0;
    let shortCallsCount = 0;
    let maxIdleGapMinutes = 0;
    let prevCallAt: number | null = null;

    for (const c of mine) {
      const meta = readMeta(c.rawProviderPayload);
      const isAndroid = meta.timingSource === "ANDROID_LOG";
      if (isAndroid) androidVerifiedCount += 1;
      else fallbackCount += 1;

      if (typeof meta.ringingSeconds === "number" && meta.ringingSeconds > 0) {
        ringingSeconds += meta.ringingSeconds;
      }

      if (isSingleDay) {
        const hr = Math.floor((c.startedAt.getTime() - rangeStart.getTime()) / 3600000);
        if (!buckets[hr]) buckets[hr] = { total: 0, connected: 0 };
        buckets[hr].total += 1;
        if (c.connectivityDisposition === "CONNECTED") buckets[hr].connected += 1;

        if (prevCallAt !== null) {
          const gapMin = Math.round((c.startedAt.getTime() - prevCallAt) / 60000);
          if (gapMin > maxIdleGapMinutes) maxIdleGapMinutes = gapMin;
        }
        prevCallAt = c.startedAt.getTime();
      }

      if (c.connectivityDisposition === "CONNECTED") {
        connected += 1;
        const dur = c.connectedDurationSeconds ?? 0;
        talkSeconds += dur;
        if (dur > 0 && dur < 10) shortCallsCount += 1;
      }
      if ((POSITIVE_INTERESTS as readonly string[]).includes(c.interestDisposition ?? "")) {
        interested += 1;
      }
    }

    const agentBreakSeconds = presenceLogs
      .filter((p) => p.userId === agent.id && p.status === "ON_BREAK")
      .reduce((s, p) => s + p.durationSeconds, 0);

    return {
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      availabilityStatus: agent.availabilityStatus,
      firstCallAt: mine[0]?.startedAt.toISOString() ?? null,
      lastCallAt: mine[mine.length - 1]?.startedAt.toISOString() ?? null,
      totalCalls: mine.length,
      connectedCalls: connected,
      interestedCount: interested,
      talkSeconds,
      ringingSeconds,
      avgTalkSeconds: connected > 0 ? Math.round(talkSeconds / connected) : 0,
      androidVerifiedCount,
      fallbackCount,
      autoLogPct: mine.length > 0 ? Math.round((androidVerifiedCount / mine.length) * 100) : 0,
      shortCallsCount,
      maxIdleGapMinutes,
      breakMinutes: Math.round(agentBreakSeconds / 60),
      hourly: buckets,
    };
  });

  // Keep Telecallers & Counsellors always visible; show Supervisors (Team Leads) only when they made calls in this range or are filtered
  const visibleMatrix = hourlyMatrix.filter(
    (r) =>
      r.role !== "SUPERVISOR" ||
      r.totalCalls > 0 ||
      r.agentId === targetAgentId ||
      r.agentId === auth.actor.id,
  );

  // Aggregate summary cards for selected caller (or all visible callers)
  const scopedMatrix = targetAgentId
    ? hourlyMatrix.filter((r) => r.agentId === targetAgentId)
    : hourlyMatrix;
  const totalCalls = scopedMatrix.reduce((s, r) => s + r.totalCalls, 0);
  const totalConnected = scopedMatrix.reduce((s, r) => s + r.connectedCalls, 0);
  const totalInterested = scopedMatrix.reduce((s, r) => s + r.interestedCount, 0);
  const totalTalkSeconds = scopedMatrix.reduce((s, r) => s + r.talkSeconds, 0);
  const totalRingingSeconds = scopedMatrix.reduce((s, r) => s + r.ringingSeconds, 0);
  const totalAndroid = scopedMatrix.reduce((s, r) => s + r.androidVerifiedCount, 0);
  const totalFallback = scopedMatrix.reduce((s, r) => s + r.fallbackCount, 0);
  const totalShort = scopedMatrix.reduce((s, r) => s + r.shortCallsCount, 0);
  const maxIdleGapMinutes = Math.max(0, ...scopedMatrix.map((r) => r.maxIdleGapMinutes));
  const totalBreakMinutes = scopedMatrix.reduce((s, r) => s + r.breakMinutes, 0);

  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  const callsPayload = recentCalls.slice(0, pageSize).map((c) => {
    const meta = readMeta(c.rawProviderPayload);
    const isAndroid = meta.timingSource === "ANDROID_LOG";
    const isFallback = meta.timingSource === "ANDROID_FALLBACK";
    return {
      id: c.id,
      leadId: c.leadId,
      leadCode: c.lead.leadCode,
      studentName: c.lead.studentName,
      courseCode: c.lead.course?.code ?? null,
      dialedPhoneDisplay: formatPhoneDisplay(c.dialedPhoneE164, !canUnmask),
      dialedNumberType: c.dialedNumberType,
      agentName: c.agent.name,
      agentRole: c.agent.role,
      whoSpoke: c.whoSpoke,
      callStatus: c.callStatus,
      connectivityDisposition: c.connectivityDisposition,
      interestDisposition: c.interestDisposition,
      connectedDurationSeconds: c.connectedDurationSeconds,
      ringingSeconds: typeof meta.ringingSeconds === "number" ? meta.ringingSeconds : 0,
      shortCall: c.connectivityDisposition === "CONNECTED" && c.connectedDurationSeconds > 0 && c.connectedDurationSeconds < 10,
      timingSource: isAndroid ? "ANDROID_LOG" : isFallback ? "ANDROID_FALLBACK" : "MANUAL",
      fallbackReason: meta.fallbackReason ?? null,
      agentNotes: c.agentNotes,
      isSandbox: c.isSandbox,
      startedAt: c.startedAt.toISOString(),
      androidTiming: isAndroid,
      endedAt: c.endedAt?.toISOString() ?? null,
      submittedAt: c.createdAt.toISOString(),
    };
  });

  // Unified chronological Activity Timeline
  type ActivityItem = {
    id: string;
    type: "call" | "visit" | "form" | "payment" | "eod";
    timestamp: string;
    actorName: string;
    title: string;
    subtitle: string;
    leadId?: string;
    badge?: string;
  };

  const activities: ActivityItem[] = [
    ...callsPayload.slice(0, 60).map((c) => ({
      id: `call-${c.id}`,
      type: "call" as const,
      timestamp: c.startedAt,
      actorName: c.agentName,
      title: `Called ${c.studentName}`,
      subtitle: `${c.connectivityDisposition ?? c.callStatus}${c.interestDisposition ? ` · ${c.interestDisposition}` : ""} · Talk ${c.connectedDurationSeconds}s${c.ringingSeconds > 0 ? ` (Ring ${c.ringingSeconds}s)` : ""}`,
      leadId: c.leadId,
      badge: c.timingSource === "ANDROID_LOG" ? "Android Log" : c.timingSource === "ANDROID_FALLBACK" ? "Fallback" : "Manual",
    })),
    ...visits.map((v) => ({
      id: `visit-${v.id}`,
      type: "visit" as const,
      timestamp: v.createdAt.toISOString(),
      actorName: v.bookedBy.name,
      title: `Institute Visit (${v.status}) · ${v.lead.studentName}`,
      subtitle: `${v.centreName ?? "Campus"} · Scheduled ${v.scheduledAt.toISOString().slice(0, 10)}`,
      leadId: v.lead.id,
      badge: "Visit",
    })),
    ...formLeads
      .filter((f) => f.admissionFormSubmittedAt)
      .map((f) => ({
        id: `form-${f.id}`,
        type: "form" as const,
        timestamp: f.admissionFormSubmittedAt!.toISOString(),
        actorName: f.assignedAgent?.name ?? "Admissions",
        title: `Admission Form · ${f.studentName}`,
        subtitle: `App No: ${f.applicationNo ?? "Pending"}`,
        leadId: f.id,
        badge: "Form",
      })),
    ...payments.map((p) => ({
      id: `pay-${p.id}`,
      type: "payment" as const,
      timestamp: p.createdAt.toISOString(),
      actorName: p.uploadedBy.name,
      title: `₹${p.amountInr.toLocaleString("en-IN")} Receipt · ${p.lead.studentName}`,
      subtitle: `Status: ${p.status.replaceAll("_", " ")}`,
      leadId: p.lead.id,
      badge: "Payment",
    })),
    ...eods.map((e) => ({
      id: `eod-${e.id}`,
      type: "eod" as const,
      timestamp: e.createdAt.toISOString(),
      actorName: e.user.name,
      title: `Daily EOD Submitted (${e.reportDate})`,
      subtitle: `${e.callsMade} calls · ${e.visitsBooked} visits · ${e.status}`,
      badge: "EOD",
    })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 150);

  return NextResponse.json({
    date: formatIstDateInput(rangeStart),
    from: formatIstDateInput(rangeStart),
    to: formatIstDateInput(rangeEndDay),
    spanDays,
    isSingleDay,
    canExport: isAdminRole(auth.actor.role) && hasPermission(auth.actor.role, "leads:export"),
    isManager: !isTelecaller,
    summary: {
      totalCalls,
      connectedCalls: totalConnected,
      connectRatePct: totalCalls > 0 ? Math.round((totalConnected / totalCalls) * 100) : 0,
      interestedCount: totalInterested,
      talkSeconds: totalTalkSeconds,
      ringingSeconds: totalRingingSeconds,
      avgTalkSeconds: totalConnected > 0 ? Math.round(totalTalkSeconds / totalConnected) : 0,
      androidVerifiedCount: totalAndroid,
      fallbackCount: totalFallback,
      autoLogPct: totalCalls > 0 ? Math.round((totalAndroid / totalCalls) * 100) : 0,
      shortCallsCount: totalShort,
      maxIdleGapMinutes,
      breakMinutes: totalBreakMinutes,
      visitsCount: visits.length,
      formsCount: formLeads.length,
      paymentsCount: payments.length,
      eodsCount: eods.length,
    },
    hours,
    hourlyMatrix: visibleMatrix,
    hasNext: recentCalls.length > pageSize,
    calls: callsPayload,
    activities,
  });
}
