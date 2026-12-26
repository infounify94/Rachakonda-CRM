import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {requireApiAuth} from "@/server/auth/rbac";
import {writeAuditLog} from "@/server/modules/audit";
import {callerSelect,pickCredit} from "@/server/modules/admissions/credit";

export async function PATCH(request:Request){
  const auth=await requireApiAuth(request,{permission:"users:manage"});
  if("errorResponse" in auth)return auth.errorResponse;
  const parsed=z.object({id:z.string().uuid(),convertedByAgentId:z.string().uuid(),reason:z.string().trim().min(3).max(255)})
    .safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return Response.json({message:"Choose a caller and give a reason."},{status:400});
  const {id,convertedByAgentId,reason}=parsed.data;
  return prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM admission_records WHERE id=${id}::uuid FOR UPDATE`;
    const before=await tx.admissionRecord.findUnique({where:{id},include:{lead:{select:{assignedTeamId:true}}}});
    const agent=await tx.user.findFirst({where:{id:convertedByAgentId,role:{in:["TELECALLER","SUPERVISOR"]}},select:callerSelect});
    if(!before||!agent)return Response.json({message:"Admission or caller unavailable."},{status:404});
    const credit=pickCredit([agent],before.lead.assignedTeamId);
    await tx.admissionRecord.update({where:{id},data:{...credit,creditOverridden:true}});
    await writeAuditLog({actorId:auth.actor.id,leadId:before.leadId,action:"ADMISSION_CREDIT_CHANGED",entityType:"AdmissionRecord",entityId:id,
      summary:"Conversion credit updated · "+reason,metadata:{previousCaller:before.convertedByAgentId,previousTeam:before.convertedTeamId,...credit,reason}},tx);
    return Response.json({ok:true});
  });
}
