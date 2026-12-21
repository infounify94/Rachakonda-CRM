import { describe, expect, it } from "vitest";
import { formatPhoneDisplay, normalizeIndianPhone } from "@/lib/phone";

describe("normalizeIndianPhone", () => {
  it("normalizes 10-digit Indian mobile numbers", () => {
    expect(normalizeIndianPhone("9876543210")).toEqual({
      valid: true,
      e164: "+919876543210",
      raw: "9876543210",
    });
  });

  it("normalizes 0-prefixed, 91-prefixed, and spaced numbers", () => {
    expect(normalizeIndianPhone("098765 43210").e164).toBe("+919876543210");
    expect(normalizeIndianPhone("91-98765-43210").e164).toBe("+919876543210");
    expect(normalizeIndianPhone("+91 (98765) 43210").e164).toBe("+919876543210");
  });

  it("rejects numbers starting below 6 or wrong lengths", () => {
    expect(normalizeIndianPhone("5876543210").valid).toBe(false);
    expect(normalizeIndianPhone("987654321").valid).toBe(false);
    expect(normalizeIndianPhone("abc9876543210").valid).toBe(false);
  });
});

describe("formatPhoneDisplay", () => {
  it("masks middle digits when masked=true", () => {
    expect(formatPhoneDisplay("+919876543210", true)).toBe("+91 98••••3210");
    expect(formatPhoneDisplay("+919876543210", false)).toBe("+91 98765 43210");
  });
});
