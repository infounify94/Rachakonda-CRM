import { NextResponse } from "next/server";
import { dispositionSchema, saveOutcome } from "@/server/modules/calls/save-outcome";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { validateDispositionOutcome } from "@/server/modules/calls/disposition";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "calls:execute" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id: callId } = await context.params;
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const call = await prisma.callRecord.findFirst({
    where: {
      id: callId,
      lead: scopeWhere,
    },
    include: { lead: true },
  });

  if (!call) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Call record not found or access denied" },
      { status: 404 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = dispositionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid disposition" },
      { status: 400 },
    );
  }

  const validation = validateDispositionOutcome({
    connectivityDisposition: parsed.data.connectivityDisposition,
    interestDisposition: parsed.data.interestDisposition,
    whoSpoke: parsed.data.whoSpoke,
    allowPriorInterest: parsed.data.allowPriorInterest,
    agentNotes: parsed.data.agentNotes,
  });

  if (!validation.valid) {
    return NextResponse.json(
      { error: "DISPOSITION_RULE_ERROR", message: validation.error },
      { status: 400 },
    );
  }

  const result = await prisma.$transaction(tx =>
    saveOutcome(tx, call, auth.actor.id, parsed.data, validation),
  );
  return NextResponse.json(result);
}
