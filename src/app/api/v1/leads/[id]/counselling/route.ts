import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const createBookingSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID", "UNDECIDED"]).default("OFFLINE"),
  centreName: z.string().max(100).optional().nullable(),
  counsellorId: z.string().uuid().optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

const patchBookingSchema = z.object({
  bookingId: z.string().uuid(),
  status: z.enum(["BOOKED", "ATTENDED", "NO_SHOW", "CANCELLED"]),
  notes: z.string().max(1000).optional().nullable(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: leadId } = await context.params;
  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({ where: { AND: [{ id: leadId }, scopeWhere] } });

  if (!lead) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Lead not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid booking" },
      { status: 400 },
    );
  }

  const booking = await prisma.$transaction(async (tx) => {
    const created = await tx.counsellingBooking.create({
      data: {
        leadId: lead.id,
        counsellorId: parsed.data.counsellorId ?? null,
        bookedById: auth.actor.id,
        scheduledAt: new Date(parsed.data.scheduledAt),
        mode: parsed.data.mode,
        centreName: parsed.data.centreName?.trim() || null,
        notes: parsed.data.notes?.trim() || null,
      },
    });

    if (lead.stage !== "ADMITTED") {
      await tx.lead.update({
        where: { id: lead.id },
        data: { stage: "COUNSELLING_BOOKED" },
      });
    }

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "COUNSELLING_BOOKED",
        entityType: "CounsellingBooking",
        entityId: created.id,
        summary: `Counselling booked (${parsed.data.mode}) for ${new Date(parsed.data.scheduledAt).toLocaleString()}`,
      },
      tx,
    );

    return created;
  });

  return NextResponse.json({ booking }, { status: 201 });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: leadId } = await context.params;
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const body = await request.json().catch(() => null);
  const parsed = patchBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid update" }, { status: 400 });
  }

  const existing = await prisma.counsellingBooking.findFirst({
    where: { id: parsed.data.bookingId, leadId, lead: scopeWhere },
  });

  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Booking not found" }, { status: 404 });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.counsellingBooking.update({
      where: { id: existing.id },
      data: {
        status: parsed.data.status,
        attendedAt: parsed.data.status === "ATTENDED" ? new Date() : existing.attendedAt,
        notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
      },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId,
        action: `COUNSELLING_${parsed.data.status}`,
        entityType: "CounsellingBooking",
        entityId: existing.id,
        summary: `Marked counselling session as ${parsed.data.status}`,
      },
      tx,
    );

    return saved;
  });

  return NextResponse.json({ booking: updated });
}
