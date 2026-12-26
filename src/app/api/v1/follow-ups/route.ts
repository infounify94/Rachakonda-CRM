import { startOfIstDay } from "@/lib/date-ist";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { formatPhoneDisplay } from "@/lib/phone";
import { hasPermission } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

const createFollowUpSchema = z.object({
  leadId: z.string().uuid(),
  dueAt: z.string().datetime({ offset: true }),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  reason: z.string().min(2).max(255),
  notes: z.string().max(1000).optional().nullable(),
  assignedToId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const bucket = url.searchParams.get("bucket") ?? "all"; // overdue | today | upcoming | completed | all
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const now = new Date();
  const startOfToday = startOfIstDay(now);
  const endOfToday = new Date(startOfToday.getTime() + 86400000 - 1);

  const bucketWhere: Prisma.FollowUpTaskWhereInput = (() => {
    switch (bucket) {
      case "overdue":
        return { status: "PENDING", dueAt: { lt: now } };
      case "today":
        return { status: "PENDING", dueAt: { gte: startOfToday, lte: endOfToday } };
      case "upcoming":
        return { status: "PENDING", dueAt: { gt: endOfToday } };
      case "completed":
        return { status: { in: ["COMPLETED", "CANCELLED"] } };
      default:
        return {};
    }
  })();

  const tasks = await prisma.followUpTask.findMany({
    where: {
      AND: [{ lead: scopeWhere }, bucketWhere],
    },
    include: {
      lead: {
        select: {
          id: true,
          leadCode: true,
          studentName: true,
          primaryPhoneE164: true,
          stage: true,
          isDnc: true,
          course: { select: { code: true, name: true } },
        },
      },
      assignedTo: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
    orderBy: [{ status: "asc" }, { dueAt: "asc" }],
    take: 150,
  });

  const canUnmask = hasPermission(auth.actor.role, "leads:unmasked_phone");

  return NextResponse.json({
    items: tasks.map((t) => ({
      ...t,
      lead: {
        ...t.lead,
        primaryPhoneDisplay: formatPhoneDisplay(t.lead.primaryPhoneE164, !canUnmask),
        primaryPhoneE164: undefined,
      },
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const idempotencyKey = request.headers.get("idempotency-key")?.trim() || null;

  const body = await request.json().catch(() => null);
  const parsed = createFollowUpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid follow-up" },
      { status: 400 },
    );
  }

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: parsed.data.leadId }, scopeWhere] },
  });

  if (!lead) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Lead not found or access denied" },
      { status: 404 },
    );
  }

  if (idempotencyKey) {
    const existing = await prisma.followUpTask.findFirst({
      where: { idempotencyKey, leadId: lead.id },
    });
    if (existing) {
      return NextResponse.json({ task: existing, deduplicated: true });
    }
  }

  if (lead.isDnc) {
    return NextResponse.json(
      { error: "DNC_SUPPRESSED", message: "Cannot schedule follow-up for a Do Not Contact lead" },
      { status: 403 },
    );
  }

  const dueAt = new Date(parsed.data.dueAt);
  const assigneeId = lead.assignedAgentId ?? auth.actor.id;
  if(parsed.data.assignedToId && parsed.data.assignedToId!==assigneeId)
    return NextResponse.json({message:"Callbacks stay with the assigned caller."},{status:409});

  const task = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM leads WHERE id=${lead.id}::uuid FOR UPDATE`;
    const current=await tx.lead.findFirst({
      where:{AND:[scopeWhere,{id:lead.id,assignedAgentId:lead.assignedAgentId,isDnc:false}]},select:{id:true}
    });
    if(!current) return null;
    const created = await tx.followUpTask.create({
      data: {
        leadId: lead.id,
        assignedToId: assigneeId,
        createdById: auth.actor.id,
        idempotencyKey,
        dueAt,
        priority: parsed.data.priority,
        reason: parsed.data.reason.trim(),
        notes: parsed.data.notes?.trim() || null,
      },
    });

    await tx.lead.update({
      where: { id: lead.id },
      data: { nextFollowUpAt: dueAt },
    });

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "FOLLOWUP_CREATED",
        entityType: "FollowUpTask",
        entityId: created.id,
        summary: `Scheduled follow-up for ${dueAt.toISOString()} (${parsed.data.reason})`,
      },
      tx,
    );

    return created;
  });

  if(!task) return NextResponse.json({message:"Ownership changed. Refresh this student."},{status:409});
  return NextResponse.json({ task }, { status: 201 });
}
