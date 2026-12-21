import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { URGENT_INTERESTS } from "@/lib/crm-constants";
import { startOfIstDay } from "@/lib/date-ist";
import { buildLeadScopeWhere, hasPermission, requireApiAuth } from "@/server/auth/rbac";
import { formatPhoneDisplay } from "@/lib/phone";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const coachNoteSchema = z.object({
  leadId: z.string().uuid(),
  note: z.string().min(2).max(500),
  markUrgent: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const bucket = url.searchParams.get("bucket") ?? "all"; // all | overdue | due_today | interested | visits
  const teamIdFilter = url.searchParams.get("teamId") || undefined;
  const agentIdFilter = url.searchParams.get("agentId") || undefined;

  const now = new Date();
  const startToday = startOfIstDay(now);
  const endToday = new Date(startToday.getTime() + 86_400_000 - 1);
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const urgentInterestsList = Array.from(URGENT_INTERESTS);

  const filters: Prisma.LeadWhereInput[] = [
    scopeWhere,
    { isDnc: false },
    { stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] } },
    {
      OR: [
        { isUrgent: true },
        { latestInterest: { in: urgentInterestsList } },
        { stage: { in: ["QUALIFIED_INTERESTED", "COUNSELLING_BOOKED"] } },
        { nextFollowUpAt: { lte: endToday } },
      ],
    },
  ];

  if (teamIdFilter && auth.actor.role !== "TELECALLER") {
    filters.push({ assignedTeamId: teamIdFilter });
  }
  if (agentIdFilter && auth.actor.role !== "TELECALLER") {
    filters.push({
      OR: [{ assignedAgentId: agentIdFilter }, { lastCalledById: agentIdFilter }],
    });
  }

  const leads = await prisma.lead.findMany({
    where: { AND: filters },
    include: {
      course: { select: { code: true, name: true } },
      assignedAgent: { select: { id: true, name: true, role: true } },
      assignedTeam: {
        select: {
          id: true,
          name: true,
          leadUser: { select: { id: true, name: true } },
        },
      },
      lastCalledBy: { select: { id: true, name: true, role: true } },
      callRecords: {
        orderBy: { startedAt: "desc" },
        take: 1,
        select: {
          startedAt: true,
          agentNotes: true,
          objectionTags: true,
          connectivityDisposition: true,
          interestDisposition: true,
          connectedDurationSeconds: true,
          whoSpoke: true,
          agent: { select: { id: true, name: true } },
        },
      },
      counsellingBookings: {
        where: { status: "BOOKED" },
        orderBy: { scheduledAt: "asc" },
        take: 1,
        select: { id: true, scheduledAt: true, centreName: true, mode: true },
      },
    },
    orderBy: [{ nextFollowUpAt: "asc" }, { leadScore: "desc" }],
    take: 100,
  });

  // Compute total calls made today by each caller involved
  const callerIds = Array.from(
    new Set(
      leads
        .flatMap((l) => [l.lastCalledById, l.assignedAgentId, l.callRecords[0]?.agent.id])
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const callerCountsRaw =
    callerIds.length > 0
      ? await prisma.callRecord.groupBy({
          by: ["agentId"],
          where: {
            agentId: { in: callerIds },
            startedAt: { gte: startToday },
          },
          _count: { _all: true },
        })
      : [];
  const callerTodayMap = new Map(callerCountsRaw.map((c) => [c.agentId, c._count._all]));
  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  const items = leads.map((lead) => {
    const lastCall = lead.callRecords[0] ?? null;
    const dueTime = lead.nextFollowUpAt?.getTime() ?? null;
    let dueStatus: "OVERDUE" | "DUE_SOON" | "TODAY" | "UPCOMING" | "HOT_NO_TIME" = "HOT_NO_TIME";
    let dueDeltaMinutes: number | null = null;

    if (dueTime !== null) {
      dueDeltaMinutes = Math.round((dueTime - now.getTime()) / 60_000);
      if (dueDeltaMinutes < 0) dueStatus = "OVERDUE";
      else if (dueDeltaMinutes <= 60) dueStatus = "DUE_SOON";
      else if (dueTime <= endToday.getTime()) dueStatus = "TODAY";
      else dueStatus = "UPCOMING";
    }

    const calledBy = lastCall?.agent ?? lead.lastCalledBy ?? lead.assignedAgent;

    return {
      id: lead.id,
      leadCode: lead.leadCode,
      studentName: lead.studentName,
      guardianName: lead.guardianName,
      primaryPhoneDisplay: formatPhoneDisplay(lead.primaryPhoneE164, !canUnmask),
      courseCode: lead.course?.code ?? null,
      city: lead.city,
      schoolCollege: lead.schoolCollege,
      preferredLanguage: lead.preferredLanguage,
      stage: lead.stage,
      leadScore: lead.leadScore,
      isUrgent: lead.isUrgent,
      latestInterest: lead.latestInterest,
      latestConnectivity: lead.latestConnectivity,
      totalCallAttempts: lead.totalCallAttempts,
      nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
      dueStatus,
      dueDeltaMinutes,
      assignedAgent: lead.assignedAgent,
      teamName: lead.assignedTeam?.name ?? "Unassigned Team",
      teamLeadName: lead.assignedTeam?.leadUser?.name ?? null,
      calledBy: calledBy
        ? {
            id: calledBy.id,
            name: calledBy.name,
            callsToday: callerTodayMap.get(calledBy.id) ?? 0,
          }
        : null,
      lastNote: lastCall?.agentNotes ?? lead.notes ?? null,
      lastObjections: lastCall?.objectionTags ?? [],
      lastCalledAt: lastCall?.startedAt?.toISOString() ?? lead.lastContactedAt?.toISOString() ?? null,
      nextVisit: lead.counsellingBookings[0]
        ? {
            id: lead.counsellingBookings[0].id,
            scheduledAt: lead.counsellingBookings[0].scheduledAt.toISOString(),
            centreName: lead.counsellingBookings[0].centreName,
            mode: lead.counsellingBookings[0].mode,
          }
        : null,
    };
  });

  // Sort: OVERDUE -> DUE_SOON -> TODAY -> HOT_NO_TIME -> UPCOMING
  const orderWeight = { OVERDUE: 0, DUE_SOON: 1, TODAY: 2, HOT_NO_TIME: 3, UPCOMING: 4 };
  items.sort((a, b) => {
    const wa = orderWeight[a.dueStatus];
    const wb = orderWeight[b.dueStatus];
    if (wa !== wb) return wa - wb;
    if (a.dueDeltaMinutes !== null && b.dueDeltaMinutes !== null) {
      return a.dueDeltaMinutes - b.dueDeltaMinutes;
    }
    return b.leadScore - a.leadScore;
  });

  const filtered =
    bucket === "overdue"
      ? items.filter((i) => i.dueStatus === "OVERDUE")
      : bucket === "due_today"
        ? items.filter((i) => i.dueStatus === "OVERDUE" || i.dueStatus === "DUE_SOON" || i.dueStatus === "TODAY")
        : bucket === "interested"
          ? items.filter((i) =>
              Boolean(
                i.latestInterest &&
                  ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
                    i.latestInterest,
                  ),
              ),
            )
          : bucket === "visits"
            ? items.filter((i) => i.nextVisit !== null)
            : items;

  return NextResponse.json({
    summary: {
      total: items.length,
      overdue: items.filter((i) => i.dueStatus === "OVERDUE").length,
      dueSoon: items.filter((i) => i.dueStatus === "DUE_SOON").length,
      dueToday: items.filter((i) => i.dueStatus === "TODAY").length,
      interestedHot: items.filter((i) =>
        Boolean(
          i.latestInterest &&
            ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
              i.latestInterest,
            ),
        ),
      ).length,
      visitsBooked: items.filter((i) => i.nextVisit !== null).length,
    },
    items: filtered,
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = coachNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Provide a valid lead and coaching note" },
      { status: 400 },
    );
  }

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: parsed.data.leadId }, scopeWhere] },
    select: { id: true, notes: true, isUrgent: true, leadCode: true },
  });
  if (!lead) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Lead not found" }, { status: 404 });
  }

  const stamped = `[${auth.actor.role === "SUPERVISOR" ? "TL" : "Admin"} Guidance · ${auth.actor.name}]: ${parsed.data.note.trim()}`;
  const updatedNotes = lead.notes ? `${stamped}\n${lead.notes}` : stamped;

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        notes: updatedNotes,
        ...(parsed.data.markUrgent !== undefined ? { isUrgent: parsed.data.markUrgent } : {}),
      },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "TL_COACHING_NOTE",
        entityType: "Lead",
        entityId: lead.id,
        summary: `Coaching note added on ${lead.leadCode}: ${parsed.data.note.trim().slice(0, 120)}`,
      },
      tx,
    );
  });

  return NextResponse.json({ ok: true });
}
