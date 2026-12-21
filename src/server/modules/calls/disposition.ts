import type {
  ConnectivityDisposition,
  InterestDisposition,
  LeadStage,
  WhoSpoke,
} from "@prisma/client";
import { INTEREST_DISPOSITIONS, isConnectedOutcome } from "@/lib/crm-constants";

export interface DispositionSubmissionInput {
  connectivityDisposition: ConnectivityDisposition;
  interestDisposition?: InterestDisposition | null;
  whoSpoke?: WhoSpoke;
  allowPriorInterest?: boolean;
  agentNotes?: string | null;
}

export interface ValidatedDispositionOutcome {
  valid: boolean;
  error?: string;
  connectivityDisposition: ConnectivityDisposition;
  interestDisposition: InterestDisposition | null;
  whoSpoke: WhoSpoke;
  suggestedStage: LeadStage;
  triggersDnc: boolean;
}

/**
 * Validates that connectivity and interest remain distinct concepts:
 * - A call that did NOT connect cannot record a fresh student interest outcome
 *   unless `allowPriorInterest` is explicitly confirmed by the agent.
 * - `DO_NOT_CONTACT` interest sets `triggersDnc = true` and suppresses the lead.
 */
export function validateDispositionOutcome(
  input: DispositionSubmissionInput,
): ValidatedDispositionOutcome {
  const connected = isConnectedOutcome(input.connectivityDisposition);
  const interest = input.interestDisposition ?? null;

  if (!connected && interest && !input.allowPriorInterest) {
    return {
      valid: false,
      error:
        "Cannot record a student interest outcome when the call did not connect (unless marking verified prior information).",
      connectivityDisposition: input.connectivityDisposition,
      interestDisposition: null,
      whoSpoke: "UNKNOWN",
      suggestedStage: "ATTEMPTING_CONTACT",
      triggersDnc: false,
    };
  }

  const whoSpoke: WhoSpoke = connected ? input.whoSpoke ?? "STUDENT" : "UNKNOWN";

  let suggestedStage: LeadStage = "ATTEMPTING_CONTACT";
  let triggersDnc = false;

  if (interest) {
    const meta = INTEREST_DISPOSITIONS.find((item) => item.value === interest);
    if (meta?.suggestedStage) {
      suggestedStage = meta.suggestedStage;
    }
    if (meta?.triggersDnc) {
      triggersDnc = true;
    }
  }

  return {
    valid: true,
    connectivityDisposition: input.connectivityDisposition,
    interestDisposition: interest,
    whoSpoke,
    suggestedStage,
    triggersDnc,
  };
}
