import {z} from "zod";
import {prisma} from "@/lib/prisma";
import {requireApiAuth} from "@/server/auth/rbac";
import {reclaim,ReclaimConflict} from "@/server/modules/assignments/reclaim";

const schema=z.object({fromAgentId:z.string().uuid(),mode:z.enum(["return_to_reserve","reassign_team_rr"]),
  reason:z.string().trim().min(2).max(255),expectedCount:z.number().int().positive().optional(),preview:z.boolean().optional()});
export async function POST(request:Request){
  const auth=await requireApiAuth(request,{permission:"leads:assign"});
  if("errorResponse" in auth)return auth.errorResponse;
  const input=schema.safeParse(await request.json().catch(()=>null));
  if(!input.success)return Response.json({message:"Invalid caller, mode or reason."},{status:400});
  try{
    const result=await prisma.$transaction(tx=>reclaim(tx,auth.actor,input.data,input.data.preview),
      {isolationLevel:"Serializable",timeout:60000});
    return Response.json(result);
  }catch(error){
    if(error instanceof ReclaimConflict)return Response.json({message:error.message},{status:error.message.startsWith("Caller")?403:409});
    if((error as {code?:string}).code==="P2034")return Response.json({message:"Queue changed. Refresh and try again."},{status:409});
    throw error;
  }
}
