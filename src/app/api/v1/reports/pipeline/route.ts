import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth,buildLeadScopeWhere } from "@/server/auth/rbac";
import { studentFilters } from "@/server/modules/leads/pipeline";

export const dynamic = "force-dynamic";

export async function GET(request:Request) {
  const auth=await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  if(!["SUPER_ADMIN","ADMIN","SUPERVISOR","COUNSELLOR"].includes(auth.actor.role))return new Response(null,{status:403});
  const scope=buildLeadScopeWhere(auth.actor);
  const teamIds=auth.actor.role==="SUPERVISOR" ? [...auth.actor.teamIds,...auth.actor.ledTeamIds] : null;
  const team=teamIds ? {teamMemberships:{some:{teamId:{in:teamIds}}}} : {};
  return prisma.$transaction(async tx=>{
    const total=await tx.lead.count({where:scope});
    const reserve=await tx.lead.count({where:{AND:[scope,studentFilters.reserve]}});
    const assigned=await tx.lead.count({where:{AND:[scope,studentFilters.assigned]}});
    const requests=await tx.leadRequest.count({where:{status:"PENDING",agent:team}});
    const users=await tx.user.findMany({
      where:{...team,...(auth.actor.role==="COUNSELLOR"?{role:{not:"SUPER_ADMIN" as const}}:{}),OR:[{role:"TELECALLER",isActive:true},{assignedLeads:{some:scope}}]},
      select:{id:true,name:true,isActive:true,role:true},orderBy:{name:"asc"},
    });
    const rows=users.map(u=>({...u,counts:{} as Record<string,number>}));
    for (const [key,filter] of Object.entries(studentFilters)) {
      if (key==="ready" || key==="all" || key==="reserve") continue;
      const counts=await tx.lead.groupBy({
        by:["assignedAgentId"], where:{AND:[scope,studentFilters.assigned,filter]},_count:{_all:true},
      });
      const lookup=new Map(counts.map(c=>[c.assignedAgentId,c._count._all]));
      for(const row of rows) row.counts[key]=lookup.get(row.id) ?? 0;
    }
    return NextResponse.json({total,reserve,assigned,requests,rows,at:new Date().toISOString()});
  },{isolationLevel:"RepeatableRead",timeout:30000});
}
