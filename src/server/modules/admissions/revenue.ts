import {prisma} from "@/lib/prisma";
import {Prisma} from "@prisma/client";

export function estimate(visits:number,enrolled:number,visitRate:number,enrolmentRate:number){
  return visits*visitRate+enrolled*enrolmentRate;
}
// A receipt contributes once per enrolled student, independent of how many
// calls, follow-ups, visits or team memberships are joined elsewhere.
export async function credits(teams?:string[]){
  if(teams && !teams.length)return [];
  return prisma.$queryRaw<{agent:string|null;team:string|null;enrolled:number;revenue:number}[]>`
    WITH enrolled AS (
      SELECT DISTINCT ON (lead_id) lead_id,converted_by_agent_id,converted_team_id
      FROM admission_records ORDER BY lead_id,enrolled_at,id
    ), paid AS (
      SELECT lead_id,sum(amount_inr) AS amount FROM registration_payments
      WHERE status='ADMIN_APPROVED' GROUP BY lead_id
    )
    SELECT converted_by_agent_id AS agent,converted_team_id AS team,count(*)::int AS enrolled,
      coalesce(sum(amount),0)::float8 AS revenue
    FROM enrolled LEFT JOIN paid USING (lead_id)
    ${teams?Prisma.sql`WHERE converted_team_id::text IN (${Prisma.join(teams)})`:Prisma.empty}
    GROUP BY converted_by_agent_id,converted_team_id`;
}
export function byAgent(items:Awaited<ReturnType<typeof credits>>){
  const map=new Map<string,{enrolled:number;revenue:number}>();
  for(const item of items){
    if(!item.agent)continue;
    const row=map.get(item.agent)??{enrolled:0,revenue:0};
    row.enrolled+=item.enrolled;row.revenue+=item.revenue;
    map.set(item.agent,row);
  }
  return map;
}

export async function revenueReport(){
  const [staff,teams,conversions,calls,followups,visits,payments]=await Promise.all([
    prisma.user.findMany({where:{role:"TELECALLER"},select:{
      id:true,name:true,isActive:true,incentivePerVisitInr:true,incentivePerAdmissionInr:true,
      reportingTo:{select:{id:true,name:true}},
      teamMemberships:{select:{teamId:true},orderBy:{teamId:"asc"}},
    },orderBy:{name:"asc"}}),
    prisma.team.findMany({select:{id:true,name:true,leadUser:{select:{id:true,name:true}}}}),
    credits(),
    prisma.$queryRaw<{agent:string;calls:number;students:number;connected:number}[]>`
      SELECT agent_id AS agent,count(*)::int AS calls,count(distinct lead_id)::int AS students,
        (count(*) filter (where connectivity_disposition='CONNECTED'))::int AS connected
      FROM call_records WHERE provider='manual' AND NOT is_sandbox AND connectivity_disposition IS NOT NULL GROUP BY agent_id`,
    prisma.followUpTask.groupBy({by:["assignedToId"],where:{status:"COMPLETED"},_count:{_all:true}}),
    prisma.counsellingBooking.groupBy({by:["bookedById"],where:{status:"ATTENDED"},_count:{_all:true}}),
    prisma.registrationPayment.groupBy({by:["status"],_sum:{amountInr:true}}),
  ]);
  const leaders=new Map<string,{name:string;callers:number;calls:number;enrolled:number;revenue:number}>();
  const teamsById=new Map(teams.map(t=>[t.id,t]));
  function leader(teamId?:string|null,manager?:{id:string;name:string}|null){
    const team=teamId?teamsById.get(teamId):null;
    const person=manager??team?.leadUser;
    const key=person?.id??teamId??"none";
    if(!leaders.has(key))leaders.set(key,{name:person?.name??team?.name??"Unassigned",callers:0,calls:0,enrolled:0,revenue:0});
    return leaders.get(key)!;
  }
  const money=byAgent(conversions);
  const callers=staff.map(u=>{
    const activity=calls.find(x=>x.agent===u.id);
    const v=visits.find(x=>x.bookedById===u.id)?._count._all??0;
    const {enrolled,revenue}=money.get(u.id)??{enrolled:0,revenue:0};
    const group=leader(u.teamMemberships[0]?.teamId,u.reportingTo);
    group.callers++;group.calls+=activity?.calls??0;
    return {id:u.id,name:u.name+(u.isActive?"":" (inactive)"),calls:activity?.calls??0,students:activity?.students??0,
      connected:activity?.connected??0,followups:followups.find(x=>x.assignedToId===u.id)?._count._all??0,visits:v,
      enrolled,revenue,incentive:estimate(v,enrolled,u.incentivePerVisitInr,u.incentivePerAdmissionInr)};
  });
  for(const c of conversions){
    const group=leader(c.team,!c.team?staff.find(u=>u.id===c.agent)?.reportingTo:null);
    group.enrolled+=c.enrolled;group.revenue+=c.revenue;
  }
  const sum=(status:string)=>payments.find(p=>p.status===status)?._sum.amountInr??0;
  const approved=sum("ADMIN_APPROVED");
  return {approved,pending:sum("PENDING_TL")+sum("TL_VERIFIED"),enrolled:conversions.reduce((n,r)=>n+r.enrolled,0),
    average:callers.length?Math.round(callers.reduce((n,r)=>n+r.revenue,0)/callers.length):0,
    unattributed:approved-callers.reduce((n,r)=>n+r.revenue,0),callers,leaders:[...leaders.values()]};
}
