import {requireApiAuth} from "@/server/auth/rbac";
import {revenueReport} from "@/server/modules/admissions/revenue";
export async function GET(request:Request){
  const auth=await requireApiAuth(request);
  if("errorResponse" in auth)return auth.errorResponse;
  if(!["SUPER_ADMIN","ADMIN","COUNSELLOR"].includes(auth.actor.role)) return new Response(null,{status:403});
  return Response.json(await revenueReport());
}
