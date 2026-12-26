import {effort} from "@/server/modules/admissions/effort";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { admissionWindow, loggedCall } from "@/server/modules/admissions/progress";

const query = z.object({
  days: z.enum(["1","7","30","all"]).default("30"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  q: z.string().trim().max(100).default(""),
  owner: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  if(auth.actor.role==="MARKETING")return new Response(null,{status:403});
  const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return NextResponse.json({message:"Invalid admission filters"}, {status:400});
  const { days, page, q, owner } = params.data;
  const match = { contains:q, mode:"insensitive" as const };
  const where: Prisma.AdmissionRecordWhereInput = {
    ...(days === "all" ? {} : { enrolledAt: admissionWindow(Number(days)) }),
    lead: { AND: [buildLeadScopeWhere(auth.actor), ...(owner ? [{assignedAgentId:owner}] : [])] },
    ...(q ? { OR: [
      {lead:{studentName:match}}, {lead:{leadCode:match}}, {studentIdCode:match},
      {lead:{assignedAgent:{name:match}}}, {course:{code:match}},
    ] } : {}),
  };
  const limit = 25;
  const [total, records] = await prisma.$transaction([
    prisma.admissionRecord.count({where}),
    prisma.admissionRecord.findMany({
      where, orderBy:[{enrolledAt:"desc"},{id:"desc"}], take:limit, skip:(page-1)*limit,
      select:{
        convertedByAgent:{select:{name:true}},id:true, enrolledAt:true, studentIdCode:true, coachingType:true, batchName:true,
        course:{select:{code:true}}, admittedBy:{select:{name:true}},
        lead:{select:{
          importBatch:{select:{fileName:true}},
          followUpTasks:{select:{assignedTo:{select:{id:true,name:true}},status:true}},
          id:true, studentName:true, leadCode:true, assignedAgent:{select:{name:true}},
          assignedTeam:{select:{name:true}}, course:{select:{code:true}},
          callRecords:{where:auth.actor.role==="TELECALLER"?{...loggedCall,agentId:auth.actor.id}:auth.actor.role==="COUNSELLOR"?{...loggedCall,agent:{role:{not:"SUPER_ADMIN"}}}:loggedCall, orderBy:{startedAt:"desc"},select:{
            startedAt:true, connectivityDisposition:true, agent:{select:{id:true,name:true}},
          }},
          counsellingBookings:{select:{status:true,bookedBy:{select:{id:true,name:true}},attendedAt:true}},
          registrationPayments:{where:{status:"ADMIN_APPROVED"},select:{amountInr:true}},
        }},
      },
    }),
  ]);
  const counts=["ADMIN","SUPER_ADMIN","AUDITOR","COUNSELLOR"].includes(auth.actor.role) ?
    await prisma.admissionRecord.groupBy({by:["convertedByAgentId"],where,_count:{_all:true}}):[];
  const people=counts.length?await prisma.user.findMany({where:{id:{in:counts.flatMap(c=>c.convertedByAgentId?[c.convertedByAgentId]:[])}},select:{id:true,name:true,role:true}}):[];
  const breakdown=counts.map(c=>({...people.find(p=>p.id===c.convertedByAgentId),count:c._count._all}));
  return NextResponse.json({total,breakdown, pages:Math.ceil(total/limit), items:records.map(r=>{
    const l=r.lead;
    const calls=l.callRecords.filter(c=>c.startedAt <= r.enrolledAt);
    const connected=calls.filter(c=>c.connectivityDisposition==="CONNECTED");
    return {
      effort:effort(calls,l.counsellingBookings,l.followUpTasks),credited:r.convertedByAgent?.name,
      sourceFile:l.importBatch?.fileName,admissionId:r.id,
      id:r.id, leadId:l.id, student:l.studentName, code:r.studentIdCode ?? null,
      course:r.course?.code ?? l.course?.code ?? "General", batch:r.batchName, coaching:r.coachingType,
      owner:l.assignedAgent?.name, team:l.assignedTeam?.name, confirmedBy:r.admittedBy.name,
      enrolledAt:r.enrolledAt, calls:calls.length, connected:connected.length,
      lastCaller:connected[0]?.agent.name, lastContact:connected[0]?.startedAt,
      visited:l.counsellingBookings.some(v=>v.attendedAt && v.attendedAt<=r.enrolledAt),
      approved:l.registrationPayments.reduce((sum,p)=>sum+p.amountInr,0),
    };
  })});
}
