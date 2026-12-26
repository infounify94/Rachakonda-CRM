import {createHash,randomBytes} from "node:crypto";
import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {requireApiAuth,buildLeadScopeWhere} from "@/server/auth/rbac";
import {writeAuditLog} from "@/server/modules/audit";

export async function POST(req:Request){
 const auth=await requireApiAuth(req,{permission:"followups:manage"});
 if("errorResponse" in auth)return auth.errorResponse;
 const body=z.object({id:z.string().uuid(),invite:z.boolean()}).safeParse(await req.json().catch(()=>null));
 if(!body.success)return new Response(null,{status:400});
 const {id,invite}=body.data;
 const token=randomBytes(32).toString("hex");
 const origin=process.env.CRM_ORIGIN || new URL(req.url).origin;
 const result=await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM leads WHERE id=${id}::uuid FOR UPDATE`;
  const lead=await tx.lead.findFirst({where:{id,isDnc:false,stage:{not:"ADMITTED"},admissions:{none:{}},AND:[buildLeadScopeWhere(auth.actor)]},include:{assignedAgent:true}});
  if(!lead?.assignedAgent?.isActive || (invite && lead.admissionFormSubmittedAt))return null;
  const owner=lead.assignedAgent;
  await tx.lead.update({where:{id},data:{latestInterest:"INTERESTED",stage:lead.admissionFormSubmittedAt?"COUNSELLING_BOOKED":"QUALIFIED_INTERESTED",...(invite?{allowWhatsapp:true}:{})}});
  if(invite){
    const data={ownerId:owner.id,digest:createHash("sha256").update(token).digest("hex"),expires:new Date(Date.now()+48*3600000),used:false};
    await tx.studentInvite.upsert({where:{leadId:id},create:{leadId:id,...data},update:data});
  }
  await writeAuditLog({actorId:auth.actor.id,leadId:id,entityId:id,entityType:"Lead",action:invite?"STUDENT_INVITED":"RETURNING_STUDENT",summary:invite?"Staff confirmed WhatsApp consent and issued form":"Student requested admission"},tx);
  const msg=`Rachakonda Solutions · Reference ${owner.name} / ${lead.leadCode}. Complete your admission form within 48 hours. Please keep this link private. ${origin}/apply#${token}`;
  return {url:invite?"https://wa.me/"+lead.primaryPhoneE164.replace(/[^0-9]/g,"")+"?text="+encodeURIComponent(msg):""};
 });
 return result?Response.json(result):Response.json({message:"Check assignment, contact restrictions or an existing application."},{status:409});
}
