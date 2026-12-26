import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {requireApiAuth,buildLeadScopeWhere} from "@/server/auth/rbac";
import {writeAuditLog} from "@/server/modules/audit";

const input=z.object({leadId:z.string().uuid(),action:z.enum(["DIAL","SKIP","CANCEL"]),target:z.enum(["PRIMARY","GUARDIAN"]).default("PRIMARY"),reason:z.string().trim().min(3).max(200).optional()});
export async function POST(req:Request){
 const auth=await requireApiAuth(req,{permission:"calls:execute"});
 if("errorResponse" in auth)return auth.errorResponse;
 const parsed=input.safeParse(await req.json().catch(()=>null));
 if(!parsed.success||(parsed.data.action!=="DIAL"&&!parsed.data.reason))return Response.json({message:"Provide a reason (3–200 characters)."}, {status:400});
 const {leadId,action,target,reason}=parsed.data;
 const agentId=auth.actor.id;
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM leads WHERE id=${leadId}::uuid FOR UPDATE`;
  const lead=await tx.lead.findFirst({where:{id:leadId,AND:[buildLeadScopeWhere(auth.actor)]},select:{stage:true,isDnc:true,allowCall:true,guardianPhoneE164:true}});
  if(!lead)return Response.json({message:"Student unavailable"},{status:404});
  const pending=await tx.pendingDial.findUnique({where:{leadId_agentId:{leadId,agentId}}});
  if(action==="DIAL"&&(lead.isDnc||!lead.allowCall||["ADMITTED","CLOSED_NOT_CONVERTED"].includes(lead.stage)||(target==="GUARDIAN"&&!lead.guardianPhoneE164)))
    return Response.json({message:"Calling unavailable."},{status:409});
  if(action==="DIAL"&&pending)return Response.json({message:"An earlier dial needs its result. Save it or mark it as not placed."},{status:409});
  if(action==="CANCEL"&&!pending)return Response.json({message:"No open dial. Refresh this page."},{status:409});
  const dial=action==="DIAL"?await tx.pendingDial.create({data:{leadId,agentId,target}}):pending;
  if(action==="CANCEL"&&pending)await tx.pendingDial.delete({where:{id:pending.id}});
  await writeAuditLog({actorId:agentId,leadId,entityType:"Dial",entityId:dial?.id??leadId,
    action:action==="DIAL"?"DIAL_REQUESTED":action==="CANCEL"?"DIAL_NOT_PLACED":"STUDENT_SKIPPED",
    summary:action==="DIAL"?`Opened ${target.toLowerCase()} dialer · connection unverified`:
      (action==="CANCEL"?"Caller marked not placed":pending?"Skipped with result pending":"Skipped without dial request")+" · "+reason},tx);
  return Response.json({ok:true});
 });
}
export async function GET(req:Request){
 const auth=await requireApiAuth(req,{permission:"calls:execute"});
 if("errorResponse" in auth)return auth.errorResponse;
 const {actor}=auth;
 const mine=new URL(req.url).searchParams.get("mine")==="1";
 const own=mine||actor.role==="TELECALLER";
 const lead=buildLeadScopeWhere(actor);
 const agent=actor.role==="COUNSELLOR"?{role:{not:"SUPER_ADMIN" as const}}:{};
 const [pending,events]=await Promise.all([
  prisma.pendingDial.findMany({where:{lead,agent,...(own?{agentId:actor.id}:{})},select:{leadId:true,target:true,createdAt:true,agentId:true,agent:{select:{name:true}},lead:{select:{studentName:true}}},orderBy:{createdAt:"asc"}}),
  !mine?prisma.auditLog.findMany({where:{lead,actor:agent,...(own?{actorId:actor.id}:{}),action:{in:["STUDENT_SKIPPED","DIAL_NOT_PLACED"]}},orderBy:{createdAt:"desc"},take:50,select:{leadId:true,summary:true,createdAt:true,actor:{select:{name:true}},lead:{select:{studentName:true}}}}):[]
 ]);
 return Response.json({pending:pending.map(p=>({...p,mine:p.agentId===actor.id})),events});
}
