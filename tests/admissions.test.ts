import { describe, expect, it, vi } from "vitest";
import { admissionProgress, admissionWindow, loggedCall } from "@/server/modules/admissions/progress";
import { GET } from "@/app/api/v1/admissions/route";
const mocks = vi.hoisted(()=>({
  groupBy:vi.fn(), findMany:vi.fn(), count:vi.fn(), auth:vi.fn(), scope:vi.fn(),
}));
vi.mock("@/lib/prisma",()=>({prisma:{
  lead:{groupBy:mocks.groupBy}, admissionRecord:{count:mocks.count,findMany:mocks.findMany},
  $transaction:(ops:unknown[])=>Promise.all(ops),
}}));
vi.mock("@/server/auth/rbac",()=>({requireApiAuth:mocks.auth,buildLeadScopeWhere:mocks.scope}));

describe("admissions and manual call history",()=>{
  const now = new Date("2026-12-20T18:30:00Z");
  it("starts a new IST day at 18:30 UTC and includes seven calendar days",()=>{
    expect(admissionWindow(7,now)).toEqual({gte:new Date("2026-12-14T18:30:00Z"),lt:new Date("2026-12-21T18:30:00Z")});
  });
  it("groups by owner and counts unassigned admissions once",async()=>{
    mocks.groupBy.mockResolvedValue([{assignedAgentId:null,_count:{_all:1}},{assignedAgentId:"a",_count:{_all:2}}]);
    const scope={assignedTeamId:{in:[]}};
    const result=await admissionProgress(scope,now);
    expect(result.total).toBe(3);
    expect(result.byOwner.get("a")).toBe(2);
    expect(mocks.groupBy.mock.calls[0][0].where.AND[0]).toEqual(scope);
  });
  it("does not return any student data without authentication",async()=>{
    mocks.auth.mockResolvedValue({errorResponse:new Response(null,{status:401})});
    expect((await GET(new Request("http://localhost/api/v1/admissions"))).status).toBe(401);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
  it("keeps filters inside the caller scope and separates post-admission calls",async()=>{
    mocks.auth.mockResolvedValue({actor:{id:"agent"}});
    mocks.scope.mockReturnValue({assignedAgentId:"agent"});
    mocks.count.mockResolvedValue(1);
    mocks.findMany.mockResolvedValue([{id:"admission", enrolledAt:now, admittedBy:{name:"Manager"},
      lead:{id:"lead", studentName:"Test",registrationPayments:[{amountInr:2500}],counsellingBookings:[],followUpTasks:[],
        callRecords:[
          {startedAt:new Date(now.getTime()+1),connectivityDisposition:"CONNECTED",agent:{name:"Other"}},
          {startedAt:new Date(now.getTime()-2),connectivityDisposition:"NO_ANSWER",agent:{id:"a",name:"First"}},
          {startedAt:new Date(now.getTime()-3),connectivityDisposition:"CONNECTED",agent:{id:"b",name:"Caller"}},
        ]}}]);
    const res=await GET(new Request("http://localhost/api/v1/admissions?days=1&q=Test"));
    expect((await res.json()).items[0]).toMatchObject({calls:2, connected:1, lastCaller:"Caller",confirmedBy:"Manager",approved:2500});
    const args=mocks.findMany.mock.calls[0][0];
    expect(args.where.lead.AND[0]).toEqual({assignedAgentId:"agent"});
    expect(args.select.lead.select.callRecords.where).toEqual(loggedCall);
  });
});
