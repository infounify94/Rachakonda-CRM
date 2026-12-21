import type { ContactPersonType, Lead, LearningMode, Prisma } from "@prisma/client";
import { formatPhoneDisplay } from "@/lib/phone";
import { hasPermission, type AuthenticatedActor } from "@/server/auth/rbac";

export interface IncomingLeadFields {
  studentName?: string | null;
  guardianName?: string | null;
  contactPersonType?: ContactPersonType | null;
  guardianPhoneE164?: string | null;
  alternatePhoneE164?: string | null;
  email?: string | null;
  courseId?: string | null;
  examYear?: number | null;
  academicCycle?: string | null;
  educationLevel?: string | null;
  learningMode?: LearningMode | null;
  city?: string | null;
  district?: string | null;
  mandal?: string | null;
  villageTown?: string | null;
  schoolCollege?: string | null;
  preferredCollege?: string | null;
  preferredLanguage?: string | null;
  preferredCentre?: string | null;
  campaignName?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  notes?: string | null;
}

/**
 * Non-destructive duplicate merge:
 * Enriches blank/null fields on an existing lead without overwriting richer existing values.
 */
export function buildNonDestructiveMerge(
  existing: Pick<
    Lead,
    | "studentName"
    | "guardianName"
    | "guardianPhoneE164"
    | "alternatePhoneE164"
    | "email"
    | "courseId"
    | "examYear"
    | "academicCycle"
    | "educationLevel"
    | "learningMode"
    | "city"
    | "district"
    | "mandal"
    | "villageTown"
    | "schoolCollege"
    | "preferredCollege"
    | "preferredLanguage"
    | "preferredCentre"
    | "campaignName"
    | "notes"
  >,
  incoming: IncomingLeadFields,
): Prisma.LeadUncheckedUpdateInput {
  const patch: Prisma.LeadUncheckedUpdateInput = {};

  const fillIfEmpty = <K extends keyof typeof existing & keyof IncomingLeadFields>(key: K) => {
    const currentVal = existing[key];
    const nextVal = incoming[key];
    const isEmpty =
      currentVal === null ||
      currentVal === undefined ||
      (typeof currentVal === "string" && currentVal.trim() === "");

    const hasIncoming =
      nextVal !== null &&
      nextVal !== undefined &&
      !(typeof nextVal === "string" && nextVal.trim() === "");

    if (isEmpty && hasIncoming) {
      patch[key] = nextVal as never;
    }
  };

  fillIfEmpty("guardianName");
  fillIfEmpty("guardianPhoneE164");
  fillIfEmpty("alternatePhoneE164");
  fillIfEmpty("email");
  fillIfEmpty("courseId");
  fillIfEmpty("examYear");
  fillIfEmpty("academicCycle");
  fillIfEmpty("educationLevel");
  fillIfEmpty("city");
  fillIfEmpty("district");
  fillIfEmpty("mandal");
  fillIfEmpty("villageTown");
  fillIfEmpty("schoolCollege");
  fillIfEmpty("preferredCollege");
  fillIfEmpty("preferredCentre");
  fillIfEmpty("campaignName");

  if (existing.learningMode === "UNDECIDED" && incoming.learningMode && incoming.learningMode !== "UNDECIDED") {
    patch.learningMode = incoming.learningMode;
  }

  if (incoming.notes && incoming.notes.trim()) {
    const trimmed = incoming.notes.trim();
    if (!existing.notes) {
      patch.notes = trimmed;
    } else if (!existing.notes.includes(trimmed)) {
      patch.notes = `${existing.notes}\n[Import merge]: ${trimmed}`;
    }
  }

  return patch;
}

export function computeRuleBasedLeadScore(input: {
  isDnc?: boolean;
  allowCall?: boolean;
  courseId?: string | null;
  examYear?: number | null;
  city?: string | null;
  guardianPhoneE164?: string | null;
  email?: string | null;
  learningMode?: LearningMode | null;
}): { score: number; breakdown: string[] } {
  if (input.isDnc || input.allowCall === false) {
    return { score: 0, breakdown: ["Suppressed / Do Not Contact overrides priority to 0"] };
  }

  let score = 30; // Base valid phone enquiry
  const breakdown: string[] = ["Valid primary phone (+30)"];

  if (input.courseId) {
    score += 20;
    breakdown.push("Target exam/course specified (+20)");
  }
  if (input.examYear) {
    score += 10;
    breakdown.push("Exam year specified (+10)");
  }
  if (input.learningMode && input.learningMode !== "UNDECIDED") {
    score += 10;
    breakdown.push("Learning mode preference specified (+10)");
  }
  if (input.guardianPhoneE164) {
    score += 15;
    breakdown.push("Parent/guardian contact available (+15)");
  }
  if (input.city) {
    score += 10;
    breakdown.push("City/location captured (+10)");
  }
  if (input.email) {
    score += 5;
    breakdown.push("Email captured (+5)");
  }

  return { score: Math.min(score, 100), breakdown };
}

export function serializeLeadPhonesForActor<
  T extends {
    primaryPhoneE164: string;
    guardianPhoneE164: string | null;
    alternatePhoneE164: string | null;
  },
>(lead: T, actor: AuthenticatedActor) {
  const canViewUnmasked = hasPermission(actor.role, "leads:unmasked_phone");
  return {
    ...lead,
    primaryPhoneDisplay: formatPhoneDisplay(lead.primaryPhoneE164, !canViewUnmasked),
    guardianPhoneDisplay: formatPhoneDisplay(lead.guardianPhoneE164, !canViewUnmasked),
    alternatePhoneDisplay: formatPhoneDisplay(lead.alternatePhoneE164, !canViewUnmasked),
    primaryPhoneE164: canViewUnmasked ? lead.primaryPhoneE164 : null,
    guardianPhoneE164: canViewUnmasked ? lead.guardianPhoneE164 : null,
    alternatePhoneE164: canViewUnmasked ? lead.alternatePhoneE164 : null,
    phonesMasked: !canViewUnmasked,
  };
}
