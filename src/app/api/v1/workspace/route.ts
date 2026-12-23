import {readyWhere} from "@/server/modules/admissions/form";
import {estimate} from "@/server/modules/admissions/revenue";
import { untouched } from "@/server/modules/calls/queue";
import { admissionProgress, loggedCall } from "@/server/modules/admissions/progress";
import { startOfIstDay } from "@/lib/date-ist";
import { queueFilter, queueOrder } from "@/server/modules/calls/queue";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatPhoneDisplay } from "@/lib/phone";
import { buildLeadScopeWhere, hasPermission, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

const MAX_PENDING_UNTOUCHED_FOR_REQUEST = 0;

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const startOfToday = startOfIstDay();

  const isTelecaller = auth.actor.role === "TELECALLER";
  const leadWhere = isTelecaller
    ? { assignedAgentId: auth.actor.id, isDnc: false }
    : { ...buildLeadScopeWhere(auth.actor), isDnc: false };

  const [
    user,
    admissions,
    assignedActiveCount,
    untouchedCount,
    completedOrClosedCount,
    callsToday,
    pendingFollowUps,
    queueLeads,
    recentRequests,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.actor.id },
      select: {
        id: true,
        name: true,
        role: true,
        maxActiveLeads: true,
        dailyCallTarget: true, incentivePerVisitInr:true,incentivePerAdmissionInr:true,
        availabilityStatus: true,
        availabilityUpdatedAt: true,
      },
    }),
    admissionProgress(buildLeadScopeWhere(auth.actor)),
    prisma.lead.count({
      where: {
        ...leadWhere,
        stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
      },
    }),
    prisma.lead.count({
      where: {
        ...leadWhere,
        ...untouched,
      },
    }),
    prisma.lead.count({
      where: {
        ...leadWhere,
        latestConnectivity: { not: null },
      },
    }),
    prisma.callRecord.findMany({
      where: {
        ...(isTelecaller ? { agentId: auth.actor.id } : { lead: leadWhere }),
        startedAt: { gte: startOfToday }, ...loggedCall,
      },
      select: {
        connectivityDisposition: true,
        interestDisposition: true,
        connectedDurationSeconds: true,
      },
    }),
    prisma.followUpTask.count({
      where: {
        assignedToId: auth.actor.id,
        lead: leadWhere,
        status: "PENDING",
        dueAt: { lte: new Date(Date.now() + 24 * 60 * 60 * 1000) },
      },
    }),
    prisma.lead.findMany({
      where: {
        ...leadWhere,
        ...queueFilter(),
      },
      include: {
        course: { select: { code: true, name: true } },
        source: { select: { name: true } },
      },
      orderBy: queueOrder,
      take: 8,
    }),
    prisma.leadRequest.findMany({
      where: { agentId: auth.actor.id },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  const connectedToday = callsToday.filter(
    (c) => c.connectivityDisposition === "CONNECTED",
  ).length;
  const interestedToday = callsToday.filter((c) =>
    [
      "HIGHLY_INTERESTED",
      "INTERESTED",
      "WANTS_BROCHURE",
      "WANTS_DEMO",
      "WANTS_COUNSELLING",
    ].includes(c.interestDisposition ?? ""),
  ).length;
  const talkSecondsToday = callsToday.reduce(
    (sum, c) => sum + (c.connectedDurationSeconds ?? 0),
    0,
  );

  const hasPendingRequest = recentRequests.some((r) => r.status === "PENDING");
  const atCapacity = isTelecaller && !!user?.maxActiveLeads && assignedActiveCount >= user.maxActiveLeads;
  const eligibleForMoreLeads =
    !hasPendingRequest && untouchedCount <= MAX_PENDING_UNTOUCHED_FOR_REQUEST;

  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  const formattedQueue = queueLeads.map((l) => ({
    id: l.id,
    leadCode: l.leadCode,
    studentName: l.studentName,
    guardianName: l.guardianName,
    contactPersonType: l.contactPersonType,
    primaryPhoneDisplay: formatPhoneDisplay(l.primaryPhoneE164, !canUnmask),
    guardianPhoneDisplay: formatPhoneDisplay(l.guardianPhoneE164, !canUnmask),
    courseCode: l.course?.code ?? null,
    courseName: l.course?.name ?? null,
    city: l.city,
    preferredLanguage: l.preferredLanguage,
    campaignName: l.campaignName,
    stage: l.stage,
    leadScore: l.leadScore,
    totalCallAttempts: l.totalCallAttempts,
    nextFollowUpAt: l.nextFollowUpAt,
  }));

  const today={gte:startOfToday,lt:new Date(startOfToday.getTime()+86400000)};
  const caller=auth.actor.id;
  const [ready,overdue,visits,attended,enrolled,approved,receipts,interestedTotal,parentDiscussionTotal,notConnectedTotal,declinedTotal,recentCallsRaw]=await Promise.all([
    prisma.lead.count({where:{AND:[leadWhere,readyWhere],admissionFormSubmittedAt:null}}),
    prisma.followUpTask.count({where:{assignedToId:caller,status:"PENDING",dueAt:{lt:new Date()},lead:leadWhere}}),
    prisma.counsellingBooking.count({where:{lead:leadWhere,scheduledAt:today}}),
    prisma.counsellingBooking.count({where:{bookedById:caller,status:"ATTENDED",attendedAt:today}}),
    prisma.admissionRecord.count({where:{convertedByAgentId:caller,enrolledAt:today}}),
    prisma.registrationPayment.aggregate({where:{status:"ADMIN_APPROVED",adminReviewedAt:today,
      lead:{admissions:{some:{convertedByAgentId:caller}}}},_sum:{amountInr:true}}),
    prisma.registrationPayment.count({where:{uploadedById:caller,status:{in:["PENDING_TL","TL_VERIFIED"]}}}),
    prisma.lead.count({where:{...leadWhere,latestInterest:{in:["HIGHLY_INTERESTED","INTERESTED","WANTS_BROCHURE","WANTS_DEMO","WANTS_COUNSELLING"]}}}),
    prisma.lead.count({where:{...leadWhere,latestInterest:"NEEDS_PARENT_DISCUSSION"}}),
    prisma.lead.count({where:{...leadWhere,latestConnectivity:{in:["NO_ANSWER","BUSY","SWITCHED_OFF","NOT_REACHABLE","OUT_OF_COVERAGE","CALL_DECLINED","INVALID_NUMBER","CALL_DROPPED"]}}}),
    prisma.lead.count({where:{...leadWhere,latestInterest:{in:["NOT_INTERESTED","ALREADY_ENROLLED_ELSEWHERE","NOT_ELIGIBLE","WRONG_AUDIENCE"]}}}),
    prisma.callRecord.findMany({
      where: {
        ...(isTelecaller ? { agentId: auth.actor.id, lead: leadWhere } : { lead: leadWhere }),
        startedAt: { gte: startOfToday },
        ...loggedCall,
      },
      include: {
        lead: {
          select: {
            id: true,
            leadCode: true,
            studentName: true,
            primaryPhoneE164: true,
            district: true,
            stage: true,
            nextFollowUpAt: true,
            course: { select: { code: true } },
          },
        },
      },
      orderBy: { startedAt: "desc" },
      take: 15,
    }),
  ]);
  const recentCallsToday = recentCallsRaw.map((c) => ({
    id: c.id,
    leadId: c.lead.id,
    leadCode: c.lead.leadCode,
    studentName: c.lead.studentName,
    primaryPhoneDisplay: formatPhoneDisplay(c.lead.primaryPhoneE164, !canUnmask),
    courseCode: c.lead.course?.code ?? null,
    district: c.lead.district,
    stage: c.lead.stage,
    connectivity: c.connectivityDisposition,
    interest: c.interestDisposition,
    whoSpoke: c.whoSpoke,
    durationSeconds: c.connectedDurationSeconds ?? 0,
    notes: c.agentNotes,
    startedAt: c.startedAt,
    nextFollowUpAt: c.lead.nextFollowUpAt,
  }));
  const monthStart = new Date(startOfToday.getTime() - 29 * 86400000);
  const weekStart = new Date(startOfToday.getTime() - 6 * 86400000);
  const [monthCalls, monthVisits, monthAdmissions, monthApproved] = await Promise.all([
    prisma.callRecord.findMany({
      where: {
        agentId: caller,
        startedAt: { gte: monthStart },
        ...loggedCall,
      },
      select: {
        startedAt: true,
        connectivityDisposition: true,
        interestDisposition: true,
        connectedDurationSeconds: true,
        rawProviderPayload: true,
      },
    }),
    prisma.counsellingBooking.findMany({
      where: { bookedById: caller, createdAt: { gte: monthStart } },
      select: { createdAt: true },
    }),
    prisma.admissionRecord.findMany({
      where: { convertedByAgentId: caller, enrolledAt: { gte: monthStart } },
      select: { enrolledAt: true },
    }),
    prisma.registrationPayment.findMany({
      where: {
        status: "ADMIN_APPROVED",
        adminReviewedAt: { gte: monthStart },
        lead: { admissions: { some: { convertedByAgentId: caller } } },
      },
      select: { amountInr: true, adminReviewedAt: true },
    }),
  ]);

  const summarizeWindow = (since: Date) => {
    const wc = monthCalls.filter((c) => c.startedAt >= since);
    const conn = wc.filter((c) => c.connectivityDisposition === "CONNECTED");
    const intr = wc.filter((c) =>
      ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_BROCHURE", "WANTS_DEMO", "WANTS_COUNSELLING"].includes(
        c.interestDisposition ?? "",
      ),
    );
    const talkSec = conn.reduce((s, c) => s + (c.connectedDurationSeconds ?? 0), 0);
    const ringSec = wc.reduce((s, c) => {
      const m = c.rawProviderPayload && typeof c.rawProviderPayload === "object" && !Array.isArray(c.rawProviderPayload)
        ? (c.rawProviderPayload as Record<string, unknown>)
        : {};
      return s + (typeof m.ringingSeconds === "number" ? m.ringingSeconds : 0);
    }, 0);
    const androidCount = wc.filter((c) => {
      const m = c.rawProviderPayload && typeof c.rawProviderPayload === "object" && !Array.isArray(c.rawProviderPayload)
        ? (c.rawProviderPayload as Record<string, unknown>)
        : {};
      return m.timingSource === "ANDROID_LOG";
    }).length;
    return {
      calls: wc.length,
      connected: conn.length,
      interested: intr.length,
      talkMinutes: Math.round(talkSec / 60),
      ringMinutes: Math.round(ringSec / 60),
      autoLogPct: wc.length > 0 ? Math.round((androidCount / wc.length) * 100) : 0,
      visits: monthVisits.filter((v) => v.createdAt >= since).length,
      enrolled: monthAdmissions.filter((a) => a.enrolledAt >= since).length,
      revenueInr: monthApproved
        .filter((p) => p.adminReviewedAt && p.adminReviewedAt >= since)
        .reduce((s, p) => s + p.amountInr, 0),
    };
  };

  return NextResponse.json({
    progress: {
      daily: summarizeWindow(startOfToday),
      weekly: summarizeWindow(weekStart),
      monthly: summarizeWindow(monthStart),
    },
    mobile:{ready,overdue,visits,receipts,enrolled,revenue:approved._sum.amountInr??0,
      incentive:estimate(attended,enrolled,user?.incentivePerVisitInr??0,user?.incentivePerAdmissionInr??0)},
    pipelineCounts:{
      remaining: untouchedCount,
      contacted: completedOrClosedCount,
      interested: interestedTotal,
      parentDiscussion: parentDiscussionTotal,
      ready,
      notConnected: notConnectedTotal,
      declined: declinedTotal,
      admitted: admissions.total,
    },
    recentCallsToday,
    agent: user,
    today: {
      admissionsToday: admissions.total,
      assignedActive: assignedActiveCount,
      contactedTotal: completedOrClosedCount,
      pendingUntouched: untouchedCount,
      callsCompletedToday: callsToday.length,
      connectedToday,
      interestedToday,
      talkMinutesToday: Math.round(talkSecondsToday / 60),
      pendingFollowUps,
    },
    leadQuota: {
      atCapacity,
      eligibleForMoreLeads,
      hasPendingRequest,
      maxPendingThreshold: MAX_PENDING_UNTOUCHED_FOR_REQUEST,
      eligibilityReason: hasPendingRequest
        ? "You already have a pending lead request awaiting Admin/Supervisor review."
        : atCapacity ? "Your active lead limit is reached. New requests go to your team lead for review."
        : untouchedCount > MAX_PENDING_UNTOUCHED_FOR_REQUEST
          ? `Save a call result for each of the ${untouchedCount} remaining students to unlock your next batch.`
          : "Ready for 10 or 20 new students — assigned instantly when you tap below.",
    },
    nextLead: formattedQueue[0] ?? null,
    queue: formattedQueue,
    recentRequests,
  });
}
