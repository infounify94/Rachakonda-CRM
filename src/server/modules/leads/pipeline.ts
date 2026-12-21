import {readyWhere} from "@/server/modules/admissions/form";
import type { Prisma } from "@prisma/client";
import { untouched } from "@/server/modules/calls/queue";

export const studentFilters = {
  all: {},
  ready: {...readyWhere, admissionFormSubmittedAt:null},
  reserve: { ...untouched, assignedAgentId: null, stage:"NEW", totalCallAttempts:0 },
  assigned: { assignedAgentId: {not:null} },
  attempted: { latestConnectivity: {not:null} },
  remaining: untouched,
  responded: {latestConnectivity:"CONNECTED"},
  unanswered: {latestConnectivity:"NO_ANSWER"},
  interested: {latestInterest:{in:["HIGHLY_INTERESTED","INTERESTED","WANTS_BROCHURE","WANTS_DEMO","WANTS_COUNSELLING"]}},
  declined: {latestInterest:"NOT_INTERESTED"},
  callbacks: {followUpTasks:{some:{status:"PENDING"}}},
  admitted: {admissions:{some:{}}},
} satisfies Record<string,Prisma.LeadWhereInput>;
