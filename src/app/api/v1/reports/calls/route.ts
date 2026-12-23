import { loggedCall } from "@/server/modules/admissions/progress";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { NextResponse } from "next/server";
import type { ConnectivityDisposition, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatPhoneDisplay } from "@/lib/phone";
import { buildLeadScopeWhere, hasPermission, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date"); // YYYY-MM-DD (local server day)
  const agentId = url.searchParams.get("agentId");
  const connectivity = url.searchParams.get("connectivity") as ConnectivityDisposition | null;

  const dayStart = startOfIstDay(dateParam ? new Date(`${dateParam}T00:00:00+05:30`) : new Date());
  const dayEnd = new Date(dayStart.getTime() + 86400000 - 1);
  const manual = loggedCall;
  const page = Math.max(1, Math.min(100000, parseInt(url.searchParams.get("page") || "1", 10) || 1));
  const pageSize = 50;

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const isTelecaller = auth.actor.role === "TELECALLER";

  const callWhere: Prisma.CallRecordWhereInput = {
    ...manual, startedAt: { gte: dayStart, lte: dayEnd },
    lead: scopeWhere,
    ...(isTelecaller ? { agentId: auth.actor.id } : {}),
    ...(agentId && !isTelecaller ? { agentId } : {}),
    ...(url.searchParams.get("positive") === "1" ? { interestDisposition: { in: ["HIGHLY_INTERESTED","INTERESTED","WANTS_DEMO","WANTS_BROCHURE","WANTS_COUNSELLING"] } } : {}),
    ...(connectivity ? { connectivityDisposition: connectivity } : {}),
  };

  const [agents, dayCalls, recentCalls] = await Promise.all([
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["TELECALLER", "COUNSELLOR"] },
        ...(auth.actor.role === "SUPERVISOR" ? {teamMemberships:{some:{teamId:{in:[...auth.actor.teamIds,...auth.actor.ledTeamIds]}}}} : {}),
        ...(isTelecaller ? { id: auth.actor.id } : {}),
      },
      select: {
        id: true,
        name: true,
        availabilityStatus: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.callRecord.findMany({
      where: {
        ...manual, startedAt: { gte: dayStart, lte: dayEnd },
        lead: scopeWhere,
        ...(isTelecaller ? { agentId: auth.actor.id } : {}),
      },
      select: {
        agentId: true,
        startedAt: true,
        connectivityDisposition: true,
        interestDisposition: true,
        connectedDurationSeconds: true,
      },
      orderBy: { startedAt: "asc" },
    }),
    prisma.callRecord.findMany({
      where: callWhere,
      include: {
        agent: { select: { id: true, name: true } },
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
      orderBy: [{ startedAt: "desc" }, {id:"desc"}],
      skip: (page-1)*pageSize, take: pageSize+1,
    }),
  ]);

  const hours = Array.from({ length: 13 }, (_, i) => i + 8); // 08:00 to 20:00

  const hourlyMatrix = agents.map((agent) => {
    const mine = dayCalls.filter((c) => c.agentId === agent.id);
    const buckets: Record<number, { total: number; connected: number }> = {};
    for (const h of hours) {
      buckets[h] = { total: 0, connected: 0 };
    }

    let connected = 0;
    let interested = 0;
    let talkSeconds = 0;

    for (const c of mine) {
      const hr = Math.floor((c.startedAt.getTime() - dayStart.getTime()) / 3600000);
      if (!buckets[hr]) buckets[hr] = { total: 0, connected: 0 };
      buckets[hr].total += 1;
      if (c.connectivityDisposition === "CONNECTED") {
        buckets[hr].connected += 1;
        connected += 1;
      }
      if (
        ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_BROCHURE", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
          c.interestDisposition ?? "",
        )
      ) {
        interested += 1;
      }
      talkSeconds += c.connectedDurationSeconds ?? 0;
    }

    return {
      agentId: agent.id,
      agentName: agent.name,
      availabilityStatus: agent.availabilityStatus,
      firstCallAt: mine[0]?.startedAt.toISOString() ?? null,
      lastCallAt: mine[mine.length - 1]?.startedAt.toISOString() ?? null,
      totalCalls: mine.length,
      connectedCalls: connected,
      interestedCount: interested,
      talkSeconds,
      hourly: buckets,
    };
  });

  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  return NextResponse.json({
    date: formatIstDateInput(dayStart),
    hours,
    hourlyMatrix,
    hasNext: recentCalls.length > pageSize,
    calls: recentCalls.slice(0,pageSize).map((c) => ({
      id: c.id,
      leadId: c.leadId,
      leadCode: c.lead.leadCode,
      studentName: c.lead.studentName,
      courseCode: c.lead.course?.code ?? null,
      dialedPhoneDisplay: formatPhoneDisplay(c.dialedPhoneE164, !canUnmask),
      dialedNumberType: c.dialedNumberType,
      agentName: c.agent.name,
      whoSpoke: c.whoSpoke,
      callStatus: c.callStatus,
      connectivityDisposition: c.connectivityDisposition,
      interestDisposition: c.interestDisposition,
      connectedDurationSeconds: c.connectedDurationSeconds,
      agentNotes: c.agentNotes,
      isSandbox: c.isSandbox,
      startedAt: c.startedAt.toISOString(),
      androidTiming: c.provider==="manual" && !!c.rawProviderPayload &&
        typeof c.rawProviderPayload==="object" && "timingSource" in c.rawProviderPayload &&
        c.rawProviderPayload.timingSource==="ANDROID_LOG",
      endedAt: c.endedAt?.toISOString() ?? null,
      submittedAt: c.createdAt.toISOString(),
    })),
  });
}
