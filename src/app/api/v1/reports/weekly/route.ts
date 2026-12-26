import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { csvCell, istWeek, type WeeklyRow } from "@/lib/week";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { untouched } from "@/server/modules/calls/queue";

const filters = z.object({
  week:z.coerce.number().int().min(0).max(260).default(0),
  role:z.enum(["TELECALLER","SUPERVISOR","COUNSELLOR"]).optional(),
  team:z.string().uuid().optional(),
  sort:z.enum(["calls","connected","admissions","revenue"]).default("calls"),
  format:z.enum(["csv","json"]).default("json"),
});
type Activity = {students:number;id:string; day:string; calls:number; connected:number; seconds:number; interested:number; parents:number};
const percent = (part:number,total:number) => total ? Math.round(part*1000/total)/10 : 0;

export async function GET(request:Request) {
  const input = filters.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  const auth = await requireApiAuth(request, {permission:input.success && input.data.format === "csv" ? "leads:export" : "leads:read_all"});
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!isAdminRole(auth.actor.role) && auth.actor.role!=="COUNSELLOR") return Response.json({message:"Admins only"},{status:403});
  if (!input.success) return Response.json({message:"Invalid report filters"},{status:400});
  const {week,team,role,sort,format} = input.data;
  const {from,until,days} = istWeek(week);
  const window = {gte:from,lt:until};
  const [people,teams] = await Promise.all([
    prisma.user.findMany({where:{role:role ?? {in:["TELECALLER","SUPERVISOR","COUNSELLOR"]},
      ...(team ? {teamMemberships:{some:{teamId:team}}} : {})},
      select:{id:true,name:true,role:true,dailyCallTarget:true,isActive:true}}),
    prisma.team.findMany({select:{id:true,name:true},orderBy:{name:"asc"}}),
  ]);
  const ids = people.map(p=>p.id);
  const byDay = days.map(date=>({date,calls:0,connected:0,interested:0,admissions:0}));
  const rows = new Map<string,WeeklyRow>(people.map(p=>[p.id,{
    id:p.id,name:p.name+(p.isActive?"":" (inactive)"),role:p.role,target:p.dailyCallTarget,
    calls:0,connected:0,rate:0,seconds:0,average:0,students:0,pending:0,interested:0,parents:0,
    booked:0,attended:0,admissions:0,conversion:0,revenue:0,met:0,eod:0,
  }]));
  // Group each source separately to avoid multiplying receipts by the number of calls.
  if (ids.length) {
    const [activity,pending,bookings,visits,eods,closed,paid] = await Promise.all([
      prisma.$queryRaw<Activity[]>`
        SELECT agent_id AS id,coalesce(to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD'),'week') AS day,
          count(*)::int AS calls, count(*) FILTER (WHERE connectivity_disposition='CONNECTED')::int AS connected,
          coalesce(sum(connected_duration_seconds) FILTER (WHERE connectivity_disposition='CONNECTED'),0)::int AS seconds,
          count(*) FILTER (WHERE interest_disposition IN ('INTERESTED','HIGHLY_INTERESTED','WANTS_COUNSELLING','WANTS_DEMO','WANTS_BROCHURE'))::int AS interested,
          count(*) FILTER (WHERE interest_disposition='NEEDS_PARENT_DISCUSSION')::int AS parents,
          count(DISTINCT lead_id) FILTER (WHERE connectivity_disposition='CONNECTED')::int AS students
        FROM call_records WHERE agent_id = ANY(${ids}::uuid[]) AND started_at >= ${from} AND started_at < ${until}
          AND provider='manual' AND NOT is_sandbox AND connectivity_disposition IS NOT NULL
        GROUP BY GROUPING SETS ((agent_id,to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD')),(agent_id))`,
      prisma.lead.groupBy({by:["assignedAgentId"],where:{...untouched,assignedAgentId:{in:ids}},_count:true}),
      prisma.counsellingBooking.groupBy({by:["bookedById"],where:{bookedById:{in:ids},createdAt:window},_count:true}),
      prisma.counsellingBooking.groupBy({by:["bookedById"],where:{bookedById:{in:ids},status:"ATTENDED",attendedAt:window},_count:true}),
      prisma.eodReport.groupBy({by:["userId"],where:{userId:{in:ids},reportDate:{gte:days[0],lte:days[6]}},_count:true}),
      prisma.$queryRaw<{id:string;day:string;total:number}[]>`
        SELECT converted_by_agent_id AS id,to_char(enrolled_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,count(*)::int AS total
        FROM (SELECT DISTINCT ON (lead_id) lead_id,converted_by_agent_id,enrolled_at FROM admission_records ORDER BY lead_id,enrolled_at,id) a
        WHERE enrolled_at >= ${from} AND enrolled_at < ${until} AND converted_by_agent_id = ANY(${ids}::uuid[]) GROUP BY 1,2`,
      prisma.$queryRaw<{id:string;total:number}[]>`
        SELECT a.converted_by_agent_id AS id,sum(p.amount_inr)::float8 AS total
        FROM registration_payments p JOIN (SELECT DISTINCT ON (lead_id) lead_id,converted_by_agent_id
          FROM admission_records ORDER BY lead_id,enrolled_at,id) a USING (lead_id)
        WHERE p.status='ADMIN_APPROVED' AND p.admin_reviewed_at >= ${from} AND p.admin_reviewed_at < ${until}
        AND a.converted_by_agent_id = ANY(${ids}::uuid[]) GROUP BY 1`,
    ]);
    for (const a of activity) {
      const row = rows.get(a.id)!;
      if (a.day==="week") {
        const {calls,connected,seconds,interested,parents,students}=a;
        Object.assign(row,{calls,connected,seconds,interested,parents,students});
      } else {
        const d=byDay[days.indexOf(a.day)];
        d.calls+=a.calls; d.connected+=a.connected; d.interested+=a.interested;
        if (row.target>0 && a.calls>=row.target) row.met++;
      }
    }
    for (const a of closed) {
      rows.get(a.id)!.admissions+=a.total;
      byDay[days.indexOf(a.day)].admissions+=a.total;
    }
    for (const p of paid) rows.get(p.id)!.revenue=p.total;
    for (const a of pending) rows.get(a.assignedAgentId!)!.pending=a._count;
    for (const a of bookings) rows.get(a.bookedById!)!.booked=a._count;
    for (const a of visits) rows.get(a.bookedById!)!.attended=a._count;
    for (const a of eods) rows.get(a.userId)!.eod=a._count;
  }
  for (const row of rows.values()) {
    row.rate=percent(row.connected,row.calls);
    row.conversion=percent(row.admissions,row.connected);
    row.average=row.connected ? Math.round(row.seconds/row.connected) : 0;
  }
  const sorted=[...rows.values()].sort((a,b)=>b[sort]-a[sort] || a.name.localeCompare(b.name));
  if (format==="csv") {
    const columns: (keyof WeeklyRow)[]=["name","role","calls","connected","rate","seconds","average","students","pending","interested","parents","booked","attended","admissions","conversion","revenue","target","met","eod"];
    const csv=[["Week starting IST",...columns],...sorted.map(r=>[days[0],...columns.map(k=>r[k])])];
    await writeAuditLog({actorId:auth.actor.id,action:"WEEKLY_REPORT_EXPORTED",entityType:"Report",
      summary:`Exported ${sorted.length} staff rows for ${days[0]}`,metadata:{...input.data,start:days[0]}});
    return new Response("\uFEFF"+csv.map(r=>r.map(csvCell).join(",")).join("\r\n"),{headers:{
      "Content-Type":"text/csv; charset=utf-8","Cache-Control":"no-store","Content-Disposition":`attachment; filename="weekly-${days[0]}.csv"`,
    }});
  }
  return Response.json({canExport:isAdminRole(auth.actor.role),days:byDay,teams,rows:sorted},{headers:{"Cache-Control":"no-store"}});
}
