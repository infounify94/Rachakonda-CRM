import {prisma} from "@/lib/prisma";
import {requireApiAuth} from "@/server/auth/rbac";
import {periodBounds} from "@/lib/activity";
import {loggedCall} from "@/server/modules/admissions/progress";
import type {Prisma} from "@prisma/client";

export async function GET(request:Request){
 const auth=await requireApiAuth(request);
 if("errorResponse" in auth)return auth.errorResponse;
 const {actor}=auth;
 const self=actor.role==="TELECALLER",tl=actor.role==="SUPERVISOR";
 const denied=()=>Response.json({message:"Employee unavailable"},{status:403});
 if(!self&&!tl&&!["ADMIN","SUPER_ADMIN","COUNSELLOR"].includes(actor.role))return denied();
 const q=new URL(request.url).searchParams;
 const range=periodBounds(q.get("day")||"",q.get("period")||"day");
 if(!range)return Response.json({message:"Choose a valid date"},{status:400});
 const staff=await prisma.user.findMany({where:self?{id:actor.id}:tl?{OR:[{id:actor.id},{role:"TELECALLER",OR:[
   {reportingToId:actor.id},{teamMemberships:{some:{teamId:{in:actor.ledTeamIds}}}}
 ]}]}:{...(actor.role==="SUPER_ADMIN"?{}:{role:{not:"SUPER_ADMIN"}})},
 select:{id:true,name:true,role:true,deletedAt:true},orderBy:[{name:"asc"},{id:"asc"}]});
 const id=q.get("employee");
 if(id&&!staff.some(s=>s.id===id))return denied();
 const ids=id?[id]:staff.map(s=>s.id);
 const staffFilter={in:ids};
 const calls:Prisma.CallRecordWhereInput={...loggedCall,isSandbox:false,agentId:staffFilter,startedAt:range};
 const assignments={toAgentId:staffFilter,createdAt:range};
 const admissions={convertedByAgentId:staffFilter,enrolledAt:range};
 const sessions={actorId:staffFilter,createdAt:range,action:{in:["AUTH_LOGIN_SUCCESS","AUTH_LOGOUT"]}};
 const kind=q.get("detail");
 const paging={take:26,skip:Math.min(100000,Math.max(0,parseInt(q.get("page")||"0")||0))*25};
 const name={select:{name:true}};
 const student={select:{leadCode:true,studentName:true,assignedAgentId:true,assignedTeamId:true}};
 const label=(l:{leadCode:string;studentName:string;assignedAgentId:string|null;assignedTeamId:string|null})=>
   (self&&l.assignedAgentId!==actor.id)||(tl&&l.assignedAgentId!==actor.id&&!actor.ledTeamIds.includes(l.assignedTeamId||"")) ? "Transferred student":l.studentName+" · "+l.leadCode;
 if(kind){
   let rows:{time:Date;who:string;text:string;href?:string}[]=[];
   if(kind==="sessions"){
    rows=(await prisma.auditLog.findMany({where:sessions,select:{createdAt:true,action:true,actor:name},orderBy:[{createdAt:"desc"},{id:"desc"}],...paging})).map(x=>({time:x.createdAt,who:x.actor!.name,text:x.action==="AUTH_LOGOUT"?"Logged out":"Logged in"}));
   }else if(kind==="assigned"){
    rows=(await prisma.leadAssignment.findMany({where:assignments,select:{createdAt:true,toAgent:name,lead:student},orderBy:[{createdAt:"desc"},{id:"desc"}],...paging})).map(x=>({time:x.createdAt,who:x.toAgent!.name,text:label(x.lead)}));
   }else if(kind==="admitted"){
    rows=(await prisma.admissionRecord.findMany({where:admissions,select:{enrolledAt:true,convertedByAgent:name,lead:student},orderBy:[{enrolledAt:"desc"},{id:"desc"}],...paging})).map(x=>({time:x.enrolledAt,who:x.convertedByAgent!.name,text:label(x.lead)}));
   }else if(kind==="reminders"&&!self){
    const due=await prisma.studentInvite.findMany({where:{used:false,expires:{lte:new Date(Date.now()+86400000)},lead:{assignedAgentId:staffFilter,isDnc:false,admissionFormSubmittedAt:null,stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]},...(tl?{OR:[{assignedTeamId:{in:actor.ledTeamIds}},{assignedAgentId:actor.id},{assignedTeamId:null}]}:{})}},
     select:{expires:true,lead:{select:{id:true,studentName:true,assignedAgent:name}}},orderBy:[{expires:"asc"},{leadId:"asc"}],...paging});
    rows=due.map(x=>({time:x.expires,who:x.lead.assignedAgent!.name,text:x.lead.studentName+(x.expires<=new Date()?" · Link expired":" · Awaiting form"),href:"/leads/"+x.lead.id}));
   }else if(["calls","connected","missed"].includes(kind)){
    rows=(await prisma.callRecord.findMany({where:{...calls,...(kind==="connected"?{connectivityDisposition:"CONNECTED"}:kind==="missed"?{NOT:{connectivityDisposition:"CONNECTED"}}:{})},
      select:{startedAt:true,agent:name,lead:student,connectivityDisposition:true,interestDisposition:true,connectedDurationSeconds:true},orderBy:[{startedAt:"desc"},{id:"desc"}],...paging}))
      .map(x=>({time:x.startedAt,who:x.agent.name,text:[label(x.lead),x.connectivityDisposition,x.interestDisposition,x.connectedDurationSeconds+"s"].filter(Boolean).join(" · ").replaceAll("_"," ")}));
   }else return denied();
   return Response.json({rows:rows.slice(0,25),more:rows.length>25});
 }
 const [trend,outcomes,assigned,admitted,events,reminders]=await Promise.all([
   prisma.$queryRaw<{day:string;calls:number;students:number}[]>`
     SELECT coalesce(to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD'),'total') AS day,
       count(*)::int AS calls,count(distinct lead_id)::int AS students
     FROM call_records WHERE agent_id=ANY(${ids}::uuid[]) AND started_at>=${range.gte} AND started_at<${range.lt}
       AND provider='manual' AND NOT is_sandbox AND connectivity_disposition IS NOT NULL
     GROUP BY GROUPING SETS ((to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD')),()) ORDER BY day`,
   prisma.callRecord.groupBy({by:["connectivityDisposition"],where:calls,_count:{_all:true},_sum:{connectedDurationSeconds:true}}),
   prisma.leadAssignment.count({where:assignments}),prisma.admissionRecord.count({where:admissions}),
   prisma.auditLog.count({where:sessions}),
   self?0:prisma.studentInvite.count({where:{used:false,expires:{lte:new Date(Date.now()+86400000)},lead:{assignedAgentId:staffFilter,isDnc:false,admissionFormSubmittedAt:null,stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]},...(tl?{OR:[{assignedTeamId:{in:actor.ledTeamIds}},{assignedAgentId:actor.id},{assignedTeamId:null}]}:{})}}})
 ]);
 const total=outcomes.reduce((s,v)=>s+v._count._all,0),connected=outcomes.find(v=>v.connectivityDisposition==="CONNECTED")?._count._all??0;
 return Response.json({trend:trend.filter(d=>d.day!=="total"),students:trend.find(d=>d.day==="total")?.students??0,staff,assigned,admitted,events,reminders,total,connected,minutes:Math.round(outcomes.reduce((s,v)=>s+(v._sum.connectedDurationSeconds||0),0)/60)});
}
