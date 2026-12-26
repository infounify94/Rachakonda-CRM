import type {Prisma} from "@prisma/client";
import {URGENT_INTERESTS} from "@/lib/crm-constants";

// Use positive matches for nullable fields so ordinary reserve rows stay visible.
export const priorityLead: Prisma.LeadWhereInput = {
  stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]},
  OR:[
    {pendingDials:{some:{}}}, {isUrgent:true}, {nextFollowUpAt:{not:null}}, {admissionFormSubmittedAt:{not:null}},
    {stage:{in:["QUALIFIED_INTERESTED","COUNSELLING_BOOKED"]}},
    {latestInterest:{not:null,in:[...URGENT_INTERESTS,"WANTS_BROCHURE"]}},
    {followUpTasks:{some:{status:"PENDING"}}},
    {counsellingBookings:{some:{status:"BOOKED"}}},
    {registrationPayments:{some:{status:{in:["PENDING_TL","TL_VERIFIED"]}}}},
  ],
};

