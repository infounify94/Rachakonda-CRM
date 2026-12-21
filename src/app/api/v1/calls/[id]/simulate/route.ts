import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";

const simSchema = z.object({
  event: z.enum(["RINGING", "ANSWERED", "COMPLETED", "FAILED"]),
});

/**
 * Sandbox-only state transition endpoint for testing click-to-call lifecycle
 * without vendor webhooks. Server timestamps compute connectedDurationSeconds.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "calls:execute" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const call = await prisma.callRecord.findFirst({
    where: { id, lead: scopeWhere },
  });

  if (!call) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Call not found" }, { status: 404 });
  }
  if (!call.isSandbox) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Cannot simulate state on live provider calls" },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = simSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid event" }, { status: 400 });
  }

  const now = new Date();
  let connectedDurationSeconds = call.connectedDurationSeconds;
  if (parsed.data.event === "COMPLETED" && call.answeredAt) {
    connectedDurationSeconds = Math.max(
      1,
      Math.round((now.getTime() - call.answeredAt.getTime()) / 1000),
    );
  }

  const updated = await prisma.callRecord.update({
    where: { id: call.id },
    data: {
      callStatus: parsed.data.event,
      ringingAt: parsed.data.event === "RINGING" ? call.ringingAt ?? now : call.ringingAt,
      answeredAt: parsed.data.event === "ANSWERED" ? call.answeredAt ?? now : call.answeredAt,
      endedAt:
        parsed.data.event === "COMPLETED" || parsed.data.event === "FAILED"
          ? now
          : call.endedAt,
      connectedDurationSeconds,
    },
  });

  return NextResponse.json({ call: updated });
}
