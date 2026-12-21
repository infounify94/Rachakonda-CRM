import crypto from "node:crypto";
import type { CallStatus } from "@prisma/client";

export interface InitiateCallRequest {
  callId: string;
  leadId: string;
  agentId: string;
  agentPhoneE164: string | null;
  destinationPhoneE164: string;
}

export interface InitiateCallResult {
  provider: string;
  providerCallRef: string;
  initialStatus: CallStatus;
  isSandbox: boolean;
  message: string;
}

export interface TelephonyWebhookEvent {
  provider: string;
  providerCallRef: string;
  status: CallStatus;
  occurredAt: Date;
  connectedDurationSeconds?: number;
  rawPayload: Record<string, unknown>;
}

export interface TelephonyProvider {
  readonly name: string;
  readonly isSandbox: boolean;
  initiateCall(input: InitiateCallRequest): Promise<InitiateCallResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
  parseWebhookEvent(payload: unknown): TelephonyWebhookEvent;
}

/**
 * Phase 1 Sandbox Simulator:
 * Models real Indian click-to-call bridge behavior without requiring vendor KYC.
 * Clearly marks all calls `isSandbox = true` so production reporting never conflates test calls.
 */
export class SandboxTelephonyAdapter implements TelephonyProvider {
  readonly name = "sandbox";
  readonly isSandbox = true;

  async initiateCall(input: InitiateCallRequest): Promise<InitiateCallResult> {
    const providerCallRef = `SBX-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    return {
      provider: this.name,
      providerCallRef,
      initialStatus: "INITIATED",
      isSandbox: true,
      message: `SANDBOX TEST MODE: Simulated bridge from agent (${input.agentPhoneE164 ?? "Web Desk"}) to ${input.destinationPhoneE164}`,
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    const secret = process.env.SANDBOX_WEBHOOK_SECRET;
    if (!secret) {
      // In local/sandbox mode without a configured secret, allow internal simulator events
      return process.env.NODE_ENV !== "production";
    }
    if (!signatureHeader) return false;
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    const expectedBuf = Buffer.from(expected, "utf8");
    const actualBuf = Buffer.from(signatureHeader, "utf8");
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  }

  parseWebhookEvent(payload: unknown): TelephonyWebhookEvent {
    const obj = (payload ?? {}) as Record<string, unknown>;
    const providerCallRef = String(obj.providerCallRef ?? "").trim();
    const allowedStatuses = new Set<CallStatus>([
      "INITIATED",
      "RINGING",
      "ANSWERED",
      "COMPLETED",
      "FAILED",
      "MISSED",
    ]);
    const rawStatus = String(obj.status ?? "COMPLETED") as CallStatus;
    const status: CallStatus = allowedStatuses.has(rawStatus) ? rawStatus : "COMPLETED";
    const parsedDate = obj.occurredAt ? new Date(String(obj.occurredAt)) : new Date();
    const occurredAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const duration =
      typeof obj.connectedDurationSeconds === "number" &&
      Number.isFinite(obj.connectedDurationSeconds) &&
      obj.connectedDurationSeconds >= 0
        ? Math.floor(obj.connectedDurationSeconds)
        : 0;

    return {
      provider: this.name,
      providerCallRef,
      status,
      occurredAt,
      connectedDurationSeconds: duration,
      rawPayload: obj,
    };
  }
}

export function getTelephonyProvider(): TelephonyProvider {
  const configured = (process.env.TELEPHONY_PROVIDER ?? "sandbox").toLowerCase();
  if (configured === "sandbox") {
    return new SandboxTelephonyAdapter();
  }
  throw new Error(
    `Telephony provider "${configured}" is not yet configured. Set TELEPHONY_PROVIDER=sandbox or register an adapter.`,
  );
}
