import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTelephonyProvider } from "@/server/modules/telephony/adapter";

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const { provider: providerName } = await context.params;
  const rawBody = await request.text();
  const provider = getTelephonyProvider();

  if (provider.name !== providerName.toLowerCase()) {
    return NextResponse.json(
      { error: "UNSUPPORTED_PROVIDER", message: `Provider ${providerName} is not active` },
      { status: 400 },
    );
  }

  const signature = request.headers.get("x-telephony-signature");
  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 401 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const event = provider.parseWebhookEvent(parsedBody);
  if (!event.providerCallRef) {
    return NextResponse.json({ error: "MISSING_CALL_REF" }, { status: 400 });
  }

  const existing = await prisma.callRecord.findUnique({
    where: { providerCallRef: event.providerCallRef },
  });

  if (!existing) {
    return NextResponse.json({ ok: true, ignored: true, reason: "Unknown call reference" });
  }

  // Idempotent / out-of-order safe update
  const isTerminal = existing.callStatus === "COMPLETED" || existing.callStatus === "FAILED";
  const incomingIsTerminal = event.status === "COMPLETED" || event.status === "FAILED";

  if (isTerminal && !incomingIsTerminal) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  const updated = await prisma.callRecord.update({
    where: { id: existing.id },
    data: {
      callStatus: event.status,
      ringingAt: event.status === "RINGING" ? existing.ringingAt ?? event.occurredAt : existing.ringingAt,
      answeredAt: event.status === "ANSWERED" ? existing.answeredAt ?? event.occurredAt : existing.answeredAt,
      endedAt: incomingIsTerminal ? existing.endedAt ?? event.occurredAt : existing.endedAt,
      connectedDurationSeconds:
        event.connectedDurationSeconds !== undefined
          ? Math.max(existing.connectedDurationSeconds, event.connectedDurationSeconds)
          : existing.connectedDurationSeconds,
      rawProviderPayload: event.rawPayload as object,
    },
  });

  return NextResponse.json({ ok: true, call: updated });
}
