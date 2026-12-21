import { describe, expect, it } from "vitest";
import {
  buildNonDestructiveMerge,
  computeRuleBasedLeadScore,
} from "@/server/modules/leads/lead-utils";

describe("buildNonDestructiveMerge", () => {
  it("fills missing fields without overwriting richer existing values", () => {
    const existing = {
      studentName: "Karthikeya Rao",
      guardianName: "Srinivas Rao",
      guardianPhoneE164: null,
      alternatePhoneE164: null,
      email: "karthik@example.com",
      courseId: "course-neet",
      examYear: 2027,
      academicCycle: "Long-Term",
      educationLevel: null,
      learningMode: "OFFLINE" as const,
      city: "Hyderabad",
      district: "Hyderabad",
      mandal: null,
      villageTown: null,
      schoolCollege: null,
      preferredCollege: null,
      preferredLanguage: "Telugu",
      preferredCentre: null,
      campaignName: "Summer-NEET",
      notes: "Interested in weekend demo",
    };

    const patch = buildNonDestructiveMerge(existing, {
      studentName: "",
      guardianName: "",
      guardianPhoneE164: "+919900112202",
      email: "",
      city: "Vijayawada", // Must NOT overwrite Hyderabad
      preferredCentre: "Madhapur",
      learningMode: "ONLINE", // Must NOT overwrite OFFLINE
      notes: "Asked for scholarship test",
    });

    expect(patch.guardianPhoneE164).toBe("+919900112202");
    expect(patch.preferredCentre).toBe("Madhapur");
    expect(patch.city).toBeUndefined();
    expect(patch.learningMode).toBeUndefined();
    expect(patch.notes).toContain("Interested in weekend demo");
    expect(patch.notes).toContain("Asked for scholarship test");
  });
});

describe("computeRuleBasedLeadScore", () => {
  it("forces score to 0 when DNC or call suppressed", () => {
    expect(
      computeRuleBasedLeadScore({
        isDnc: true,
        courseId: "neet",
        examYear: 2027,
        city: "Hyderabad",
      }).score,
    ).toBe(0);
  });

  it("scores complete coaching enquiries higher", () => {
    const res = computeRuleBasedLeadScore({
      courseId: "neet",
      examYear: 2027,
      learningMode: "OFFLINE",
      guardianPhoneE164: "+919900112202",
      city: "Hyderabad",
      email: "a@b.com",
    });
    expect(res.score).toBe(100);
  });
});
