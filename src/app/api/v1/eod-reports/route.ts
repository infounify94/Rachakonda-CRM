import { loggedCall } from "@/server/modules/admissions/progress";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const submitEodSchema = z.object({
  summaryNotes: z.string().max(1500).optional().nullable(),
});

const reviewEodSchema = z.object({
  reportId: z.string().uuid(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const now = new Date();
  const reportDate = formatIstDateInput(now);
  const startToday = startOfIstDay(now);
  const endToday = new Date(startToday.getTime() + 86_400_000 - 1);

  const isAdmin = isAdminRole(auth.actor.role);
  const isTl = auth.actor.role === "SUPERVISOR";
  const teamIds = Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]));

  // Live metrics for actor (today)
  const myCalls = await prisma.callRecord.findMany({
    where: { ...loggedCall, agentId: auth.actor.id, startedAt: { gte: startToday, lte: endToday } },
    select: { connectivityDisposition: true, interestDisposition: true },
  });
  const myVisitsBooked = await prisma.counsellingBooking.count({
    where: { bookedById: auth.actor.id, createdAt: { gte: startToday, lte: endToday } },
  });
  const myVisitsAttended = await prisma.counsellingBooking.count({
    where: { bookedById: auth.actor.id, status: "ATTENDED", attendedAt: { gte: startToday, lte: endToday } },
  });
  const myFees = await prisma.registrationPayment.aggregate({
    where: { uploadedById: auth.actor.id, createdAt: { gte: startToday, lte: endToday } },
    _sum: { amountInr: true },
  });

  const liveToday = {
    reportDate,
    callsMade: myCalls.length,
    connectedCalls: myCalls.filter((c) => c.connectivityDisposition === "CONNECTED").length,
    interestedCount: myCalls.filter(
      (c) =>
        c.interestDisposition &&
        ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
          c.interestDisposition,
        ),
    ).length,
    visitsBooked: myVisitsBooked,
    visitsAttended: myVisitsAttended,
    feesUploadedInr: myFees._sum.amountInr ?? 0,
  };

  const reports = await prisma.eodReport.findMany({
    where: auth.actor.role==="COUNSELLOR"?{user:{role:{not:"SUPER_ADMIN"}}}:isAdmin
      ? undefined
      : isTl
        ? { OR: [{ userId: auth.actor.id }, { teamId: { in: teamIds } }] }
        : { userId: auth.actor.id },
    include: {
      user: { select: { id: true, name: true, role: true } },
      team: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ reportDate: "desc" }, { createdAt: "desc" }],
    take: 50,
  });

  return NextResponse.json({
    reportDate,
    liveToday,
    myTodaySubmitted: reports.some((r) => r.userId === auth.actor.id && r.reportDate === reportDate),
    reports,
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => ({}));
  const parsed = submitEodSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid EOD notes" }, { status: 400 });
  }

  const now = new Date();
  const reportDate = formatIstDateInput(now);
  const startToday = startOfIstDay(now);
  const endToday = new Date(startToday.getTime() + 86_400_000 - 1);

  const isTl = auth.actor.role === "SUPERVISOR";
  const primaryTeamId = auth.actor.ledTeamIds[0] ?? auth.actor.teamIds[0] ?? null;
  const teamMemberUsers =
    isTl && primaryTeamId
      ? await prisma.teamMember.findMany({
          where: { teamId: primaryTeamId },
          select: { userId: true },
        })
      : [];

  const targetUserIds = isTl
    ? Array.from(new Set([auth.actor.id, ...teamMemberUsers.map((m) => m.userId)]))
    : [auth.actor.id];

  const [calls, visitsBooked, visitsAttended, fees] = await Promise.all([
    prisma.callRecord.findMany({
      where: { ...loggedCall, agentId: { in: targetUserIds }, startedAt: { gte: startToday, lte: endToday } },
      select: { connectivityDisposition: true, interestDisposition: true },
    }),
    prisma.counsellingBooking.count({
      where: { bookedById: { in: targetUserIds }, createdAt: { gte: startToday, lte: endToday } },
    }),
    prisma.counsellingBooking.count({
      where: {
        bookedById: { in: targetUserIds },
        status: "ATTENDED",
        attendedAt: { gte: startToday, lte: endToday },
      },
    }),
    prisma.registrationPayment.aggregate({
      where: { uploadedById: { in: targetUserIds }, createdAt: { gte: startToday, lte: endToday } },
      _sum: { amountInr: true },
    }),
  ]);

  const metrics = {
    callsMade: calls.length,
    connectedCalls: calls.filter((c) => c.connectivityDisposition === "CONNECTED").length,
    interestedCount: calls.filter(
      (c) =>
        c.interestDisposition &&
        ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
          c.interestDisposition,
        ),
    ).length,
    visitsBooked,
    visitsAttended,
    feesUploadedInr: fees._sum.amountInr ?? 0,
  };

  const report = await prisma.$transaction(async (tx) => {
    const saved = await tx.eodReport.upsert({
      where: { userId_reportDate: { userId: auth.actor.id, reportDate } },
      update: {
        ...metrics,
        summaryNotes: parsed.data.summaryNotes?.trim() || null,
        status: "SUBMITTED",
      },
      create: {
        userId: auth.actor.id,
        teamId: primaryTeamId,
        reportDate,
        roleScope: isTl ? "TEAM_LEAD" : "TELECALLER",
        ...metrics,
        summaryNotes: parsed.data.summaryNotes?.trim() || null,
        status: "SUBMITTED",
      },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: isTl ? "TL_EOD_SUBMITTED" : "CALLER_EOD_SUBMITTED",
        entityType: "EodReport",
        entityId: saved.id,
        summary: `Submitted EOD (${reportDate}): ${metrics.callsMade} calls, ${metrics.visitsBooked} visits, ₹${metrics.feesUploadedInr} fees`,
      },
      tx,
    );
    return saved;
  });

  return NextResponse.json({ report }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = reviewEodSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid report ID" }, { status: 400 });
  }

  const report = await prisma.eodReport.update({
    where: { id: parsed.data.reportId },
    data: {
      status: "REVIEWED",
      reviewedById: auth.actor.id,
      reviewedAt: new Date(),
    },
  });

  await writeAuditLog({
    actorId: auth.actor.id,
    action: "EOD_REPORT_REVIEWED",
    entityType: "EodReport",
    entityId: report.id,
    summary: `Signed off EOD report (${report.reportDate})`,
  });

  return NextResponse.json({ report });
}
