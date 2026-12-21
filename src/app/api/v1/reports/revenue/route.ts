import {requireApiAuth} from "@/server/auth/rbac";
import {revenueReport} from "@/server/modules/admissions/revenue";
export async function GET(request:Request){
  const auth=await requireApiAuth(request,{permission:"users:manage"});
  if("errorResponse" in auth)return auth.errorResponse;
  return Response.json(await revenueReport());
}
