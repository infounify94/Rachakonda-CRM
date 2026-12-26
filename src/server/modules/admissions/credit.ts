import type {Prisma} from "@prisma/client";

type Caller={id:string;role:string;teamMemberships:{teamId:string}[]};
export function pickCredit(candidates:(Caller|null|undefined)[],leadTeam:string|null){
  const caller=candidates.find(c=>c && ["TELECALLER","SUPERVISOR"].includes(c.role));
  const teams=caller?.teamMemberships.map(m=>m.teamId)??[];
  return {convertedByAgentId:caller?.id??null,convertedTeamId:leadTeam && teams.includes(leadTeam)?leadTeam:teams[0]??null};
}
export const callerSelect={id:true,role:true,teamMemberships:{select:{teamId:true},orderBy:{teamId:"asc"}}} as const;

export async function conversionCredit(tx:Prisma.TransactionClient,leadId:string){
  const lead=await tx.lead.findUniqueOrThrow({where:{id:leadId},select:{
    latestConnectivity:true,lastCalledBy:{select:callerSelect},
    assignedTeamId:true,assignedAgent:{select:callerSelect},admissionFormSubmittedBy:{select:callerSelect},
    registrationPayments:{where:{status:"ADMIN_APPROVED",amountInr:2500,uploadedBy:{role:{in:["TELECALLER","SUPERVISOR"]}}},
      orderBy:{adminReviewedAt:"asc"},take:1,select:{uploadedBy:{select:callerSelect}}},
    callRecords:{where:{connectivityDisposition:"CONNECTED",agent:{role:{in:["TELECALLER","SUPERVISOR"]}},isSandbox:false},
      orderBy:{startedAt:"desc"},take:1,select:{agent:{select:callerSelect}}},
  }});
  return pickCredit([lead.registrationPayments[0]?.uploadedBy,lead.admissionFormSubmittedBy,
    lead.callRecords[0]?.agent,lead.latestConnectivity==="CONNECTED"?lead.lastCalledBy:null,lead.assignedAgent],lead.assignedTeamId);
}
export function canApprove(status:string,role:string){
  return status==="TL_VERIFIED" && ["SUPER_ADMIN","AUDITOR"].includes(role);
}
