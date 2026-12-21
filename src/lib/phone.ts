/**
 * Indian phone normalization and role-based masking utilities.
 * Canonical format stored in PostgreSQL: +91XXXXXXXXXX (13 chars).
 */

export interface PhoneNormalizationResult {
  valid: boolean;
  e164: string | null;
  raw: string;
  error?: string;
}

/**
 * Normalizes messy Indian phone strings (e.g. "098765 43210", "91-9876543210",
 * "+91 9876543210", "9876543210") into canonical E.164 "+91XXXXXXXXXX".
 */
export function normalizeIndianPhone(input: string | null | undefined): PhoneNormalizationResult {
  const raw = (input ?? "").trim();
  if (!raw) {
    return { valid: false, e164: null, raw, error: "Phone number is empty" };
  }

  // Strip spaces, dashes, dots, parentheses, and leading '+'
  const digits = raw.replace(/[\s\-().+]/g, "");
  if (!/^\d+$/.test(digits)) {
    return { valid: false, e164: null, raw, error: "Phone contains non-numeric characters" };
  }

  let tenDigit = digits;
  if (digits.length === 12 && digits.startsWith("91")) {
    tenDigit = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    tenDigit = digits.slice(1);
  } else if (digits.length === 13 && digits.startsWith("091")) {
    tenDigit = digits.slice(3);
  }

  if (tenDigit.length !== 10) {
    return {
      valid: false,
      e164: null,
      raw,
      error: "Indian mobile number must resolve to 10 digits",
    };
  }

  if (!/^[6-9]\d{9}$/.test(tenDigit)) {
    return {
      valid: false,
      e164: null,
      raw,
      error: "Indian mobile number must start with digits 6-9",
    };
  }

  return {
    valid: true,
    e164: `+91${tenDigit}`,
    raw,
  };
}

/**
 * Formats "+919876543210" as "+91 98765 43210" or masks middle digits when restricted.
 */
export function formatPhoneDisplay(e164: string | null | undefined, masked = false): string {
  if (!e164) return "—";
  const cleaned = e164.trim();
  if (cleaned.startsWith("+91") && cleaned.length === 13) {
    const local = cleaned.slice(3);
    if (masked) {
      return `+91 ${local.slice(0, 2)}••••${local.slice(6)}`;
    }
    return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  if (masked && cleaned.length > 4) {
    return `${cleaned.slice(0, 2)}••••${cleaned.slice(-4)}`;
  }
  return cleaned;
}
