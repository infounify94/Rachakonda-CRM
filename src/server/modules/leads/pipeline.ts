import {readyWhere} from "@/server/modules/admissions/form";
import type { Prisma } from "@prisma/client";
import { untouched } from "@/server/modules/calls/queue";

export const studentFilters = {
  all: {},
  ready: {...readyWhere, admissionFormSubmittedAt:null},
  reserve: { ...untouched, assignedAgentId: null, stage:"NEW", totalCallAttempts:0 },
  assigned: { assignedAgentId: {not:null} },
  attempted: { latestConnectivity: {not:null} },
  contacted: { latestConnectivity: {not:null} },
  remaining: untouched,
  responded: {latestConnectivity:"CONNECTED"},
  unanswered: {latestConnectivity:"NO_ANSWER"},
  not_connected: {latestConnectivity:{in:["NO_ANSWER","BUSY","SWITCHED_OFF","NOT_REACHABLE","OUT_OF_COVERAGE","CALL_DECLINED","INVALID_NUMBER","CALL_DROPPED"]}},
  interested: {latestInterest:{in:["HIGHLY_INTERESTED","INTERESTED","WANTS_BROCHURE","WANTS_DEMO","WANTS_COUNSELLING"]}},
  parent_discussion: {latestInterest:"NEEDS_PARENT_DISCUSSION"},
  declined: {latestInterest:{in:["NOT_INTERESTED","ALREADY_ENROLLED_ELSEWHERE","NOT_ELIGIBLE","WRONG_AUDIENCE"]}},
  callbacks: {followUpTasks:{some:{status:"PENDING"}}},
  admitted: {admissions:{some:{}}},
} satisfies Record<string,Prisma.LeadWhereInput>;
