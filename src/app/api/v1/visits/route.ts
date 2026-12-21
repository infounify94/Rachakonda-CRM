import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { formatIstDateInput, startOfIstDay } from "@/lib/date-ist";
import { buildLeadScopeWhere, hasPermission, requireApiAuth } from "@/server/auth/rbac";
import { formatPhoneDisplay } from "@/lib/phone";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const filter = url.searchParams.get("filter") ?? "all"; // all | today | upcoming | attended | no_show

  const now = new Date();
  const startToday = startOfIstDay(now);
  const endToday = new Date(startToday.getTime() + 86_400_000 - 1);
  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  const bookings = await prisma.counsellingBooking.findMany({
    where: { lead: scopeWhere },
    include: {
      lead: {
        select: {
          id: true,
          leadCode: true,
          studentName: true,
          primaryPhoneE164: true,
          city: true,
          course: { select: { code: true } },
          assignedAgent: { select: { id: true, name: true } },
          assignedTeam: { select: { id: true, name: true } },
        },
      },
      bookedBy: { select: { id: true, name: true } },
    },
    orderBy: { scheduledAt: "asc" },
    take: 150,
  });

  const stats = {
    totalBooked: bookings.length,
    todayWalkIns: bookings.filter(
      (b) => b.scheduledAt >= startToday && b.scheduledAt <= endToday && b.status === "BOOKED",
    ).length,
    attended: bookings.filter((b) => b.status === "ATTENDED").length,
    noShow: bookings.filter((b) => b.status === "NO_SHOW").length,
    pendingUpcoming: bookings.filter((b) => b.status === "BOOKED").length,
    showUpRatePct:
      bookings.filter((b) => b.status === "ATTENDED" || b.status === "NO_SHOW").length > 0
        ? Number(
            (
              (bookings.filter((b) => b.status === "ATTENDED").length /
                bookings.filter((b) => b.status === "ATTENDED" || b.status === "NO_SHOW").length) *
              100
            ).toFixed(1),
          )
        : 0,
  };

  const todayKey = formatIstDateInput(now);
  const filtered = bookings.filter((b) => {
    const isToday = formatIstDateInput(b.scheduledAt) === todayKey;
    if (filter === "today") return isToday;
    if (filter === "upcoming") return b.status === "BOOKED";
    if (filter === "attended") return b.status === "ATTENDED";
    if (filter === "no_show") return b.status === "NO_SHOW";
    return true;
  });

  return NextResponse.json({
    stats,
    items: filtered.map((b) => ({
      id: b.id,
      leadId: b.lead.id,
      leadCode: b.lead.leadCode,
      studentName: b.lead.studentName,
      primaryPhoneDisplay: formatPhoneDisplay(b.lead.primaryPhoneE164, !canUnmask),
      courseCode: b.lead.course?.code ?? null,
      city: b.lead.city,
      teamName: b.lead.assignedTeam?.name ?? "Default",
      bookedByName: b.bookedBy.name,
      assignedAgentName: b.lead.assignedAgent?.name ?? "Unassigned",
      scheduledAt: b.scheduledAt.toISOString(),
      mode: b.mode,
      centreName: b.centreName ?? "Main Campus",
      status: b.status,
      notes: b.notes,
      isToday: formatIstDateInput(b.scheduledAt) === todayKey,
    })),
  });
}
