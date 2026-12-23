import {credits,byAgent} from "@/server/modules/admissions/revenue";
import { loggedCall } from "@/server/modules/admissions/progress";
import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";

export const dynamic = "force-dynamic";

type ExportType = "leads" | "calls" | "payments" | "visits" | "attendance" | "incentives";

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:export" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const type = (url.searchParams.get("type") ?? "leads") as ExportType;
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const todayStr = formatIstDateInput();

  let columns: string[] = [];
  let rows: (string | number | null)[][] = [];

  if (type === "leads") {
    const items = await prisma.lead.findMany({
      include: {
        course: { select: { code: true } },
        assignedAgent: { select: { name: true } },
        assignedTeam: { select: { name: true } },
        source: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    columns = [
      "Lead Code",
      "Application No",
      "Student Name",
      "Mobile (+91)",
      "Parent Name",
      "Parent Mobile",
      "Course",
      "Coaching Type",
      "District",
      "Mandal",
      "Village/Town",
      "School/College",
      "Preferred College",
      "Exam Year",
      "Exam Score",
      "Exam Rank",
      "Eligibility",
      "Stage",
      "Latest Interest",
      "DNC",
      "Assigned Telecaller",
      "Team",
      "Source",
      "Campaign",
      "Calls Attempted",
      "Created At",
    ];
    rows = items.map((l) => [
      l.leadCode,
      l.applicationNo ?? "",
      l.studentName,
      l.primaryPhoneE164,
      l.guardianName ?? "",
      l.guardianPhoneE164 ?? "",
      l.course?.code ?? "",
      l.coachingType,
      l.district ?? l.city ?? "",
      l.mandal ?? "",
      l.villageTown ?? "",
      l.schoolCollege ?? "",
      l.preferredCollege ?? "",
      l.examYear ?? "",
      l.entranceExamScore ?? "",
      l.entranceExamRank ?? "",
      l.eligibilityStatus,
      l.stage,
      l.latestInterest ?? "",
      l.isDnc ? "YES" : "NO",
      l.assignedAgent?.name ?? "",
      l.assignedTeam?.name ?? "",
      l.source?.name ?? "",
      l.campaignName ?? "",
      l.totalCallAttempts,
      l.createdAt.toISOString(),
    ]);
  } else if (type === "calls") {
    const fromParam = url.searchParams.get("from");
    const toParam = url.searchParams.get("to");
    const dateFilter =
      fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)
        ? {
            gte: startOfIstDay(new Date(`${fromParam}T00:00:00+05:30`)),
            lte: new Date(
              startOfIstDay(
                new Date(`${(toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : fromParam)}T00:00:00+05:30`),
              ).getTime() + 86400000 - 1,
            ),
          }
        : undefined;

    const items = await prisma.callRecord.findMany({
      where: { ...loggedCall, ...(dateFilter ? { startedAt: dateFilter } : {}) },
      include: {
        lead: { select: { leadCode: true, studentName: true, primaryPhoneE164: true } },
        agent: { select: { name: true, role: true } },
      },
      orderBy: { startedAt: "desc" },
      take: 10000,
    });
    const fmtIst = (d: Date | null) =>
      d
        ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })
        : "";
    columns = [
      "Started (IST)",
      "Ended (IST)",
      "Saved (IST)",
      "Timing Source",
      "Fallback Reason",
      "Agent",
      "Role",
      "Lead Code",
      "Student",
      "Dialed Number",
      "Connectivity",
      "Interest",
      "Who Spoke",
      "Talk Only (s, no ring)",
      "Ringing (s)",
      "Short Call (<10s)",
      "Objections",
      "Notes",
    ];
    rows = items.map((c) => {
      const meta =
        c.rawProviderPayload && typeof c.rawProviderPayload === "object" && !Array.isArray(c.rawProviderPayload)
          ? (c.rawProviderPayload as Record<string, unknown>)
          : {};
      const source =
        meta.timingSource === "ANDROID_LOG"
          ? "ANDROID_LOG"
          : meta.timingSource === "ANDROID_FALLBACK"
            ? "ANDROID_FALLBACK"
            : "MANUAL";
      const ringing = typeof meta.ringingSeconds === "number" ? meta.ringingSeconds : 0;
      const isShort = c.connectivityDisposition === "CONNECTED" && c.connectedDurationSeconds > 0 && c.connectedDurationSeconds < 10;
      return [
        fmtIst(c.startedAt),
        fmtIst(c.endedAt),
        fmtIst(c.createdAt),
        source,
        typeof meta.fallbackReason === "string" ? meta.fallbackReason : "",
        c.agent.name,
        c.agent.role,
        c.lead.leadCode,
        c.lead.studentName,
        c.dialedPhoneE164,
        c.connectivityDisposition ?? c.callStatus,
        c.interestDisposition ?? "",
        c.whoSpoke,
        c.connectedDurationSeconds,
        ringing,
        isShort ? "YES" : "NO",
        c.objectionTags.join(", "),
        c.agentNotes ?? "",
      ];
    });
  } else if (type === "payments") {
    const items = await prisma.registrationPayment.findMany({
      include: {
        lead: { select: { leadCode: true, studentName: true, applicationNo: true } },
        uploadedBy: { select: { name: true } },
        tlReviewedBy: { select: { name: true } },
        adminReviewedBy: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    columns = [
      "Created At",
      "Lead Code",
      "Application No",
      "Student",
      "Amount (INR)",
      "Method",
      "UTR Reference",
      "Status",
      "Uploaded By",
      "TL Reviewed By",
      "Admin Approved By",
    ];
    rows = items.map((p) => [
      p.createdAt.toISOString(),
      p.lead.leadCode,
      p.lead.applicationNo ?? "",
      p.lead.studentName,
      p.amountInr,
      p.paymentMethod,
      p.utrReference ?? "",
      p.status,
      p.uploadedBy.name,
      p.tlReviewedBy?.name ?? "",
      p.adminReviewedBy?.name ?? "",
    ]);
  } else if (type === "visits") {
    const items = await prisma.counsellingBooking.findMany({
      include: {
        lead: { select: { leadCode: true, studentName: true, course: { select: { code: true } } } },
        bookedBy: { select: { name: true } },
      },
      orderBy: { scheduledAt: "desc" },
      take: 5000,
    });
    columns = ["Scheduled At", "Lead Code", "Student", "Course", "Mode", "Centre", "Status", "Booked By", "Notes"];
    rows = items.map((v) => [
      v.scheduledAt.toISOString(),
      v.lead.leadCode,
      v.lead.studentName,
      v.lead.course?.code ?? "",
      v.mode,
      v.centreName ?? "",
      v.status,
      v.bookedBy.name,
      v.notes ?? "",
    ]);
  } else {
    // attendance or incentives
    const todayStart = startOfIstDay();
    const [users, callsToday, presenceToday, visitsAttended, approvedPayments] = await Promise.all([
      prisma.user.findMany({
        where: { role: { in: ["TELECALLER", "SUPERVISOR", "COUNSELLOR"] }, isActive: true },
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
        },
        orderBy: { name: "asc" },
      }),
      prisma.callRecord.groupBy({
        by: ["agentId"],
        where: { ...loggedCall, startedAt: { gte: todayStart } },
        _count: { id: true },
      }),
      prisma.agentPresenceLog.findMany({
        where: { startedAt: { gte: todayStart } },
        select: { userId: true, status: true, durationSeconds: true },
      }),
      prisma.counsellingBooking.groupBy({
        by: ["bookedById"],
        where: { status: "ATTENDED" },
        _count: { id: true },
      }),
      credits(),
    ]);

    const callMap = new Map(callsToday.map((c) => [c.agentId, c._count.id]));
    const visitMap = new Map(visitsAttended.map((v) => [v.bookedById, v._count.id]));
    const credited=byAgent(approvedPayments);

    if (type === "attendance") {
      columns = ["Date", "Staff Name", "Email", "Role", "Status", "Last Login", "Calls Today", "Target", "Online (min)", "Break (min)"];
      rows = users.map((u) => {
        const logs = presenceToday.filter((p) => p.userId === u.id);
        const onlineMin = Math.round(logs.filter((p) => p.status === "ONLINE").reduce((s, p) => s + p.durationSeconds, 0) / 60);
        const breakMin = Math.round(logs.filter((p) => p.status === "ON_BREAK").reduce((s, p) => s + p.durationSeconds, 0) / 60);
        return [
          todayStr,
          u.name,
          u.email,
          u.role,
          u.availabilityStatus,
          u.lastLoginAt?.toISOString() ?? "",
          callMap.get(u.id) ?? 0,
          u.dailyCallTarget,
          onlineMin,
          breakMin,
        ];
      });
    } else {
      columns = [
        "Staff Name",
        "Role",
        "Attended Visits",
        "Rate/Visit (INR)",
        "Credited enrolments",
        "Rate/Reg (INR)",
        "Approved Fees (INR)",
        "Est. Incentive (INR)",
      ];
      rows = users.map((u) => {
        const visits = visitMap.get(u.id) ?? 0;
        const regs = credited.get(u.id)?.enrolled ?? 0;
        return [
          u.name,
          u.role,
          visits,
          u.incentivePerVisitInr,
          regs,
          u.incentivePerAdmissionInr,
          credited.get(u.id)?.revenue ?? 0,
          visits * u.incentivePerVisitInr + regs * u.incentivePerAdmissionInr,
        ];
      });
    }
  }

  await writeAuditLog({
    actorId: auth.actor.id,
    action: "DATA_EXPORT_DOWNLOADED",
    entityType: "ReportExport",
    summary: `Exported ${type} report (${rows.length} rows, ${format.toUpperCase()})`,
  });

  const fileName = `rachakonda_${type}_${todayStr}.${format}`;

  if (format === "csv") {
    const csvLines = [
      columns.map(escapeCsvCell).join(","),
      ...rows.map((r) => r.map(escapeCsvCell).join(",")),
    ];
    return new NextResponse("\uFEFF" + csvLines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(type.toUpperCase());
  sheet.addRow(columns);
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(row);
  }
  sheet.columns.forEach((col) => {
    col.width = 18;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
