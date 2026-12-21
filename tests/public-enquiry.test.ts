import { describe, expect, it } from "vitest";
import { publicEnquirySchema } from "@/server/modules/leads/public-enquiry";

describe("publicEnquirySchema", () => {
  it("requires explicit privacy consent and defaults WhatsApp/email opt-in to false", () => {
    const missingConsent = publicEnquirySchema.safeParse({
      studentName: "Sravani",
      primaryPhone: "9876543210",
      privacyAccepted: false,
    });
    expect(missingConsent.success).toBe(false);

    const valid = publicEnquirySchema.safeParse({
      studentName: "Sravani",
      primaryPhone: "9876543210",
      privacyAccepted: true,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.allowCall).toBe(true);
      expect(valid.data.allowWhatsapp).toBe(false);
      expect(valid.data.allowEmail).toBe(false);
    }
  });
});
