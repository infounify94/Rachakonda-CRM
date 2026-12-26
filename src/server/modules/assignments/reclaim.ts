import {priorityLead} from "../leads/priority";
import type { Prisma } from "@prisma/client";
import type { AuthenticatedActor } from "@/server/auth/rbac";
import { untouched } from "@/server/modules/calls/queue";
import { allocate } from "./assignment-engine";
import { writeAuditLog } from "../audit";

export function reclaimFilter(id:string, teams?:string[]): Prisma.LeadWhereInput {
  return {
    ...untouched, NOT:priorityLead, assignedAgentId:id,
    ...(teams ? {assignedTeamId:{in:teams}} : {}),
    nextFollowUpAt:null, admissionFormSubmittedAt:null,
    callRecords:{none:{connectivityDisposition:{not:null}}},
    followUpTasks:{none:{status:"PENDING"}},
    counsellingBookings:{none:{status:"BOOKED"}},
    admissions:{none:{}},
    registrationPayments:{none:{status:{not:"REJECTED"}}},
  };
}

export class ReclaimConflict extends Error {}
export async function reclaim(tx:Prisma.TransactionClient, actor:AuthenticatedActor,
  input:{fromAgentId:string;mode:"return_to_reserve"|"reassign_team_rr";reason:string;expectedCount?:number}, preview=false){
  const {fromAgentId,mode,reason}=input;
  const teams=actor.role==="SUPERVISOR"?[...actor.teamIds,...actor.ledTeamIds]:undefined;
  const caller=await tx.user.findFirst({where:{id:fromAgentId,role:"TELECALLER",
    ...(teams?{teamMemberships:{some:{teamId:{in:teams}}}}:{})},select:{id:true}});
  if(!caller) throw new ReclaimConflict("Caller not found in your teams.");
  const where=reclaimFilter(fromAgentId,teams);
  if(preview) return {count:await tx.lead.count({where})};
  const leads=await tx.lead.findMany({where,select:{id:true,assignedTeamId:true},orderBy:{id:"asc"}});
  const count=leads.length;
  if(!count || (input.expectedCount!==undefined && input.expectedCount!==count))
    throw new ReclaimConflict("Eligible count changed. Reopen the preview.");
  if(mode==="return_to_reserve"){
    const changed=await tx.lead.updateMany({where,data:{assignedAgentId:null,assignedAt:null,stage:"NEW",isUrgent:false}});
    if(changed.count!==count) throw new ReclaimConflict("Queue changed. Retry.");
    await tx.leadAssignment.createMany({data:leads.map(l=>({leadId:l.id,fromAgentId,toAgentId:null,assignedById:actor.id,mode:"SUPERVISOR_REASSIGN" as const,reason}))});
  }else{
    for(const teamId of new Set(leads.map(l=>l.assignedTeamId))){
      if(!teamId) throw new ReclaimConflict("Some students have no team. Return them to reserve instead.");
      const ids=leads.filter(l=>l.assignedTeamId===teamId).map(l=>l.id);
      const result=await allocate(tx,{leadIds:ids,teamId,allowedTeamIds:teams,absentId:fromAgentId,
        pool:"owned",mode:"ROUND_ROBIN",reason,actorId:actor.id});
      if(result.assigned.length!==ids.length) throw new ReclaimConflict("Insufficient team capacity. Nothing moved. Try returning to reserve.");
    }
  }
  await writeAuditLog({actorId:actor.id,entityType:"User",entityId:fromAgentId,action:"LEADS_RECLAIMED_FROM_ABSENT_CALLER",
    summary:`Reclaimed ${count} untouched students · ${reason}`,metadata:{fromAgentId,mode,reason,count,leadIds:leads.map(l=>l.id)}},tx);
  return {count};
}
