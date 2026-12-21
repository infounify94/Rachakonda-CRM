import type {
  ConnectivityDisposition,
  InterestDisposition,
  LeadStage,
  UserRole,
  WhoSpoke,
} from "@prisma/client";

export const LEAD_STAGE_META: Record<
  LeadStage,
  { label: string; order: number; tone: "neutral" | "info" | "warning" | "success" | "danger" }
> = {
  NEW: { label: "New", order: 1, tone: "info" },
  ASSIGNED: { label: "Assigned", order: 2, tone: "info" },
  ATTEMPTING_CONTACT: { label: "Attempting Contact", order: 3, tone: "warning" },
  QUALIFIED_INTERESTED: { label: "Qualified / Interested", order: 4, tone: "success" },
  COUNSELLING_BOOKED: { label: "Counselling Booked", order: 5, tone: "success" },
  ADMITTED: { label: "Admitted", order: 6, tone: "success" },
  CLOSED_NOT_CONVERTED: { label: "Closed / Not Converted", order: 7, tone: "danger" },
};

export const CONNECTIVITY_DISPOSITIONS: {
  value: ConnectivityDisposition;
  label: string;
  isConnected: boolean;
}[] = [
  { value: "CONNECTED", label: "Connected / Answered", isConnected: true },
  { value: "NO_ANSWER", label: "No Answer", isConnected: false },
  { value: "BUSY", label: "Busy", isConnected: false },
  { value: "SWITCHED_OFF", label: "Switched Off", isConnected: false },
  { value: "NOT_REACHABLE", label: "Not Reachable", isConnected: false },
  { value: "OUT_OF_COVERAGE", label: "Out of Coverage", isConnected: false },
  { value: "CALL_DECLINED", label: "Call Declined", isConnected: false },
  { value: "INVALID_NUMBER", label: "Invalid Number", isConnected: false },
  { value: "CALL_DROPPED", label: "Disconnected / Call Dropped", isConnected: false },
  { value: "PROVIDER_FAILURE", label: "Provider Failure", isConnected: false },
  { value: "TECHNICAL_FAILURE", label: "Technical Failure", isConnected: false },
];

export const INTEREST_DISPOSITIONS: {
  value: InterestDisposition;
  label: string;
  suggestedStage?: LeadStage;
  triggersDnc?: boolean;
}[] = [
  { value: "HIGHLY_INTERESTED", label: "Highly Interested", suggestedStage: "QUALIFIED_INTERESTED" },
  { value: "INTERESTED", label: "Interested", suggestedStage: "QUALIFIED_INTERESTED" },
  { value: "CONSIDERING", label: "Somewhat Interested / Considering", suggestedStage: "ATTEMPTING_CONTACT" },
  { value: "WANTS_BROCHURE", label: "Wants Course Info / Brochure", suggestedStage: "QUALIFIED_INTERESTED" },
  { value: "WANTS_DEMO", label: "Wants Demo Class", suggestedStage: "QUALIFIED_INTERESTED" },
  { value: "WANTS_COUNSELLING", label: "Wants Counselling", suggestedStage: "COUNSELLING_BOOKED" },
  { value: "NEEDS_PARENT_DISCUSSION", label: "Needs Parent/Guardian Discussion", suggestedStage: "ATTEMPTING_CONTACT" },
  { value: "CALLBACK_REQUESTED", label: "Callback Requested", suggestedStage: "ATTEMPTING_CONTACT" },
  { value: "NOT_INTERESTED", label: "Not Interested", suggestedStage: "CLOSED_NOT_CONVERTED" },
  { value: "ALREADY_ENROLLED_ELSEWHERE", label: "Already Enrolled Elsewhere", suggestedStage: "CLOSED_NOT_CONVERTED" },
  { value: "NOT_ELIGIBLE", label: "Not Eligible for Programme", suggestedStage: "CLOSED_NOT_CONVERTED" },
  { value: "WRONG_AUDIENCE", label: "Wrong Audience / Not Relevant", suggestedStage: "CLOSED_NOT_CONVERTED" },
  { value: "DO_NOT_CONTACT", label: "Do Not Contact (Suppress)", suggestedStage: "CLOSED_NOT_CONVERTED", triggersDnc: true },
];

export const WHO_SPOKE_OPTIONS: { value: WhoSpoke; label: string }[] = [
  { value: "STUDENT", label: "Student" },
  { value: "PARENT_GUARDIAN", label: "Parent / Guardian" },
  { value: "BOTH", label: "Student & Parent Together" },
  { value: "OTHER", label: "Other Family Member" },
  { value: "UNKNOWN", label: "Not Connected / Unknown" },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin Manager",
  SUPERVISOR: "Team Lead",
  TELECALLER: "Telecaller",
  COUNSELLOR: "Admission Counsellor",
  MARKETING: "Marketing User",
  AUDITOR: "Read-only Auditor",
};

export const OBJECTION_TAG_OPTIONS: { code: string; label: string }[] = [
  { code: "FEES_2500", label: "Why ₹2,500 fee?" },
  { code: "COURSE_TIMINGS", label: "Course timings" },
  { code: "RANK_ELIGIBILITY", label: "Rank / Eligibility" },
  { code: "HOSTEL_DISTANCE", label: "Hostel / Distance" },
  { code: "PARENT_DISCUSSION", label: "Parent discussion" },
  { code: "NEEDS_DEMO", label: "Wants demo class" },
  { code: "JOINED_OTHER", label: "Joined other institute" },
  { code: "OTHER", label: "Other concern" },
];

export const PAYMENT_STATUS_META: Record<
  "PENDING_TL" | "TL_VERIFIED" | "ADMIN_APPROVED" | "REJECTED",
  { label: string; tone: "warning" | "info" | "success" | "danger" }
> = {
  PENDING_TL: { label: "Pending TL Check", tone: "warning" },
  TL_VERIFIED: { label: "TL Verified · Awaiting Admin", tone: "info" },
  ADMIN_APPROVED: { label: "Admin Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
};

export const URGENT_INTERESTS = new Set<InterestDisposition>([
  "HIGHLY_INTERESTED",
  "INTERESTED",
  "WANTS_COUNSELLING",
  "WANTS_DEMO",
  "CALLBACK_REQUESTED",
  "NEEDS_PARENT_DISCUSSION",
]);

export function isConnectedOutcome(disposition: ConnectivityDisposition): boolean {
  return disposition === "CONNECTED";
}

const ENUM_OVERRIDES: Record<string, string> = {
  PARENT_GUARDIAN: "Parent / Guardian",
  BOTH: "Student & Parent",
  STUDENT: "Student",
  ALREADY_ENROLLED_ELSEWHERE: "Already Enrolled",
  NEEDS_PARENT_DISCUSSION: "Parent Discussion",
  QUALIFIED_INTERESTED: "Qualified / Interested",
  COUNSELLING_BOOKED: "Counselling Booked",
  ATTEMPTING_CONTACT: "Attempting Contact",
  CLOSED_NOT_CONVERTED: "Closed / Not Converted",
  DO_NOT_CONTACT: "Do Not Contact",
  ON_BREAK: "On Break",
  ON_CALL: "On Call",
  NO_SHOW: "No Show",
  UNDECIDED: "Undecided",
};

export function formatEnumLabel(value: string | null | undefined): string {
  if (!value) return "—";
  if (ENUM_OVERRIDES[value]) return ENUM_OVERRIDES[value];
  return value
    .toLowerCase()
    .split("_")
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}

export function formatMinutesCompact(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return "0m";
  if (totalMinutes < 60) return `${Math.round(totalMinutes)}m`;
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = Math.round(totalMinutes % 60);
  if (days > 0) return `${days}d ${hours}h`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m === 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
