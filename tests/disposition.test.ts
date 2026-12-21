import { describe, expect, it } from "vitest";
import { validateDispositionOutcome } from "@/server/modules/calls/disposition";

describe("validateDispositionOutcome", () => {
  it("rejects fresh interest disposition when call was not connected", () => {
    const res = validateDispositionOutcome({
      connectivityDisposition: "NO_ANSWER",
      interestDisposition: "INTERESTED",
      whoSpoke: "STUDENT",
    });
    expect(res.valid).toBe(false);
  });

  it("allows interest on unconnected call only when allowPriorInterest=true", () => {
    const res = validateDispositionOutcome({
      connectivityDisposition: "SWITCHED_OFF",
      interestDisposition: "CALLBACK_REQUESTED",
      allowPriorInterest: true,
    });
    expect(res.valid).toBe(true);
    expect(res.whoSpoke).toBe("UNKNOWN");
  });

  it("records whoSpoke and triggers DNC when DO_NOT_CONTACT is selected", () => {
    const res = validateDispositionOutcome({
      connectivityDisposition: "CONNECTED",
      interestDisposition: "DO_NOT_CONTACT",
      whoSpoke: "PARENT_GUARDIAN",
    });
    expect(res.valid).toBe(true);
    expect(res.whoSpoke).toBe("PARENT_GUARDIAN");
    expect(res.triggersDnc).toBe(true);
    expect(res.suggestedStage).toBe("CLOSED_NOT_CONVERTED");
  });
});
