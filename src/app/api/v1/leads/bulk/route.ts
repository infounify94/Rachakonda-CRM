import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const bulkUpdateSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SET_STAGE"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    stage: z.enum([
      "NEW",
      "ASSIGNED",
      "ATTEMPTING_CONTACT",
      "QUALIFIED_INTERESTED",
      "COUNSELLING_BOOKED",
      "CLOSED_NOT_CONVERTED",
    ]),
    reason: z.string().min(2).max(255).default("Bulk stage update"),
  }),
  z.object({
    action: z.literal("MARK_DNC"),
    leadIds: z.array(z.string().uuid()).min(1).max(200),
    reason: z.string().min(2).max(255).default("Bulk Do Not Contact suppression"),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = bulkUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid bulk payload" },
      { status: 400 },
    );
  }

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const matchingLeads = await prisma.lead.findMany({
    where: {
      AND: [scopeWhere, { id: { in: parsed.data.leadIds } }],
    },
    select: { id: true, leadCode: true },
  });

  if (matchingLeads.length === 0) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "No permitted leads matched the bulk request" },
      { status: 404 },
    );
  }

  const targetIds = matchingLeads.map((item) => item.id);
  const now = new Date();

  if (parsed.data.action === "MARK_DNC") {
    const reason = parsed.data.reason.trim();
    await prisma.$transaction([
      prisma.lead.updateMany({
        where: { id: { in: targetIds } },
        data: {
          stage: "CLOSED_NOT_CONVERTED",
          latestInterest: "DO_NOT_CONTACT",
          isDnc: true,
          dncReason: reason,
          dncUpdatedAt: now,
          allowCall: false,
          allowWhatsapp: false,
          allowEmail: false,
          leadScore: 0,
        },
      }),
      prisma.followUpTask.updateMany({
        where: { leadId: { in: targetIds }, status: "PENDING" },
        data: { status: "CANCELLED", notes: `Cancelled due to bulk DNC: ${reason}` },
      }),
    ]);

    await writeAuditLog({
      actorId: auth.actor.id,
      action: "LEADS_BULK_DNC",
      entityType: "Lead",
      summary: `Marked ${targetIds.length} lead(s) as Do Not Contact: ${reason}`,
      metadata: { leadIds: targetIds },
    });

    return NextResponse.json({
      updatedCount: targetIds.length,
      action: "MARK_DNC",
    });
  }

  // Do not let bulk SET_STAGE move DNC-suppressed leads back into active stages
  const nextStage = parsed.data.stage;
  const stageReason = parsed.data.reason.trim();
  const nonDncFilter = nextStage !== "CLOSED_NOT_CONVERTED" ? { isDnc: false } : {};
  const stageUpdated = await prisma.$transaction(async (tx) => {
    const res = await tx.lead.updateMany({
      where: { id: { in: targetIds }, stage:{not:"ADMITTED"}, ...nonDncFilter },
      data: { stage: nextStage },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "LEADS_BULK_STAGE",
        entityType: "Lead",
        summary: `Bulk moved ${res.count} lead(s) to stage ${nextStage} (${stageReason})`,
        metadata: { leadIds: targetIds, stage: nextStage, updatedCount: res.count },
      },
      tx,
    );
    return res;
  });

  return NextResponse.json({
    updatedCount: stageUpdated.count,
    action: "SET_STAGE",
    stage: nextStage,
  });
}
