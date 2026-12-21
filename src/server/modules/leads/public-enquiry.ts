import { z } from "zod";

export const publicEnquirySchema = z.object({
  studentName: z.string().min(2, "Student name is required").max(160),
  guardianName: z.string().max(160).optional().nullable(),
  contactPersonType: z.enum(["STUDENT", "PARENT_GUARDIAN", "BOTH"]).default("STUDENT"),
  primaryPhone: z.string().min(8, "Valid mobile number is required"),
  guardianPhone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  courseCode: z.string().max(40).optional().nullable(),
  examYear: z.number().int().min(2024).max(2035).optional().nullable(),
  learningMode: z.enum(["ONLINE", "OFFLINE", "HYBRID", "UNDECIDED"]).default("UNDECIDED"),
  city: z.string().max(100).optional().nullable(),
  preferredLanguage: z.string().max(40).default("Telugu"),
  sourceCode: z.string().max(60).default("WEBSITE_ENQUIRY"),
  campaignName: z.string().max(120).optional().nullable(),
  utmSource: z.string().max(120).optional().nullable(),
  utmMedium: z.string().max(120).optional().nullable(),
  utmCampaign: z.string().max(120).optional().nullable(),
  allowCall: z.boolean().default(true),
  allowWhatsapp: z.boolean().default(false),
  allowEmail: z.boolean().default(false),
  privacyAccepted: z.literal(true, {
    errorMap: () => ({ message: "Please accept the privacy notice before submitting" }),
  }),
  notes: z.string().max(1000).optional().nullable(),
  websiteHp: z.string().optional(), // Honeypot field (must remain blank)
});

export type PublicEnquiryInput = z.infer<typeof publicEnquirySchema>;
