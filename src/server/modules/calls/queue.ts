import type { Prisma } from "@prisma/client";

export function queueFilter(freshOnly = false, now = new Date()): Prisma.LeadWhereInput {
  return {
    isDnc: false, allowCall: true,
    stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
    OR: [
      { nextFollowUpAt: null, latestConnectivity: null },
      ...(freshOnly ? [] : [{ nextFollowUpAt: { lte: now } }]),
    ],
  };
}

export const queueOrder: Prisma.LeadOrderByWithRelationInput[] = [
  { nextFollowUpAt: { sort: "asc", nulls: "last" } },
  { leadScore: "desc" }, { createdAt: "asc" }, { id: "asc" },
];

// Each new student needs one saved outcome. Repeat attempts never unlock extra contacts.
export const untouched = {
  isDnc: false, allowCall: true, latestConnectivity: null,
  stage: {notIn: ["ADMITTED","CLOSED_NOT_CONVERTED"]},
} satisfies Prisma.LeadWhereInput;
