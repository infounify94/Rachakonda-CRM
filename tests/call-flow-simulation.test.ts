import { describe, expect, it } from "vitest";
import { readTimingEvent } from "@/lib/android-timing";
import {
  BROCHURE_TRIGGER_INTERESTS,
  buildCourseBrochureEmailHtml,
  buildCourseBrochureWhatsAppText,
  buildCourseBrochureWhatsAppUrl,
} from "@/server/modules/notifications";
import { validateDispositionOutcome } from "@/server/modules/calls/disposition";
import { dispositionSchema } from "@/server/modules/calls/save-outcome";
import { hasPermission } from "@/server/auth/rbac";

describe("Complete Android Call & Post-Call Brochure Simulation", () => {
  it("allows both Telecaller and Team Lead (SUPERVISOR) to execute calls", () => {
    expect(hasPermission("TELECALLER", "calls:execute")).toBe(true);
    expect(hasPermission("SUPERVISOR", "calls:execute")).toBe(true);
  });

  it("simulates 1) ringing-only call (0s talk) excluded from connected duration", () => {
    const now = Date.now();
    const raw = JSON.stringify({
      type: "rscrm.call",
      token: "tok-ring-1",
      start: now - 35_000,
      end: now - 13_000,
      seconds: 0,
      ringing: 22,
      fallbackReason: "",
    });
    const parsed = readTimingEvent(raw, "tok-ring-1", now);
    expect(parsed?.timing?.seconds).toBe(0);
    expect(parsed?.timing?.ringing).toBe(22);

    // Properly saved as NO_ANSWER
    const outcome = dispositionSchema.parse({
      timingSource: "ANDROID_LOG",
      reportedStart: new Date(parsed!.timing!.start).toISOString(),
      reportedEnd: new Date(parsed!.timing!.end).toISOString(),
      connectedDurationSeconds: 0,
      ringingSeconds: 22,
      connectivityDisposition: "NO_ANSWER",
    });
    expect(validateDispositionOutcome(outcome).valid).toBe(true);
  });

  it("simulates 2) connected interested call with ringing split, objections, notes & brochure", () => {
    const now = Date.now();
    const raw = JSON.stringify({
      type: "rscrm.call",
      token: "tok-conn-1",
      start: now - 180_000,
      end: now - 31_000,
      seconds: 135, // 2m 15s true talk time
      ringing: 14, // excluded from talk time
      fallbackReason: "",
    });
    const parsed = readTimingEvent(raw, "tok-conn-1", now);
    expect(parsed?.timing?.seconds).toBe(135);
    expect(parsed?.timing?.ringing).toBe(14);

    const outcome = dispositionSchema.parse({
      timingSource: "ANDROID_LOG",
      reportedStart: new Date(parsed!.timing!.start).toISOString(),
      reportedEnd: new Date(parsed!.timing!.end).toISOString(),
      connectedDurationSeconds: 135,
      ringingSeconds: 14,
      connectivityDisposition: "CONNECTED",
      interestDisposition: "INTERESTED",
      whoSpoke: "PARENT_GUARDIAN",
      objectionTags: ["FEES_2500", "COURSE_TIMINGS"],
      agentNotes: "Parent wants morning EAPCET batch; asked for brochure on email & WhatsApp.",
      followUpDueAt: new Date(now + 86_400_000).toISOString(),
    });
    expect(validateDispositionOutcome(outcome).valid).toBe(true);
    expect(BROCHURE_TRIGGER_INTERESTS.has("INTERESTED")).toBe(true);

    const html = buildCourseBrochureEmailHtml({
      studentName: "Kiran Kumar",
      courseCode: "EAPCET",
      coachingType: "FREE",
      callerName: "Ananya Reddy",
      city: "Karimnagar",
    });
    expect(html).toContain("EAPCET Coaching Programme");
    expect(html).toContain("Kiran Kumar");
    expect(html).toContain("Ananya Reddy");
    expect(html).toContain("Brochure &amp; Course Details");

    const waTextTe = buildCourseBrochureWhatsAppText({
      studentName: "Kiran Kumar",
      courseCode: "POLYCET",
      coachingType: "FREE",
      callerName: "Ananya Reddy",
      preferredLanguage: "Telugu",
    });
    expect(waTextTe).toContain("నమస్కారం Kiran Kumar");
    expect(waTextTe).toContain("POLYCET");

    const waUrl = buildCourseBrochureWhatsAppUrl({
      phoneE164: "+919876543210",
      studentName: "Kiran Kumar",
      courseCode: "EAPCET",
    });
    expect(waUrl?.startsWith("https://wa.me/919876543210?text=")).toBe(true);
  });

  it("simulates 3) Android permission blocked fallback flagged honestly with reason", () => {
    const raw = JSON.stringify({
      type: "rscrm.call",
      token: "tok-fb-1",
      fallbackReason: "PERMISSION_DENIED",
    });
    const parsed = readTimingEvent(raw, "tok-fb-1");
    expect(parsed).toEqual({ timing: null, fallbackReason: "PERMISSION_DENIED" });

    const outcome = dispositionSchema.parse({
      timingSource: "ANDROID_FALLBACK",
      fallbackReason: "Android blocked call-log permission on this phone",
      connectedDurationSeconds: 0,
      connectivityDisposition: "NO_ANSWER",
    });
    expect(outcome.timingSource).toBe("ANDROID_FALLBACK");
  });

  it("simulates 4) Do Not Contact disables brochure triggers and keeps DNC strict", () => {
    const res = validateDispositionOutcome({
      connectivityDisposition: "CONNECTED",
      interestDisposition: "DO_NOT_CONTACT",
      whoSpoke: "STUDENT",
    });
    expect(res.valid).toBe(true);
    expect(res.triggersDnc).toBe(true);
    expect(BROCHURE_TRIGGER_INTERESTS.has("DO_NOT_CONTACT")).toBe(false);
  });
});
