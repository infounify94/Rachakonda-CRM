import {describe,it,expect,vi} from "vitest";
import {reclaimFilter,reclaim} from "@/server/modules/assignments/reclaim";
import {formSchema} from "@/server/modules/admissions/form";
import {readyForForm} from "@/lib/admission";
import {pickCredit,canApprove} from "@/server/modules/admissions/credit";
import {effort} from "@/server/modules/admissions/effort";
import {byAgent} from "@/server/modules/admissions/revenue";

const caller=(id:string,role="TELECALLER")=>({id,role,teamMemberships:[{teamId:"old"},{teamId:"team"}]});
describe("absent caller",()=>{
  it("protects existing outcomes, hot callbacks and enrolled students even if the lead summary is stale",()=>{
    expect(reclaimFilter("a",[])).toMatchObject({
      assignedAgentId:"a",assignedTeamId:{in:[]},isDnc:false,allowCall:true,latestConnectivity:null,
      stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]},nextFollowUpAt:null,followUpTasks:{none:{status:"PENDING"}},
      callRecords:{none:{connectivityDisposition:{not:null}}},admissions:{none:{}},admissionFormSubmittedAt:null,
    });
  });
  it("does not write during preview or when the confirmed count has changed",async()=>{
    const updateMany=vi.fn();
    const tx={user:{findFirst:async()=>({id:"a"})},lead:{count:async()=>2,findMany:async()=>[{id:"id"}],updateMany}} as unknown as Parameters<typeof reclaim>[0];
    const actor={id:"supervisor",sessionId:"test",name:"Supervisor",email:"tl@example.org",mustChangePassword:false,role:"SUPERVISOR",teamIds:["team"],ledTeamIds:[]} as Parameters<typeof reclaim>[1];
    const params={fromAgentId:"a",reason:"Leave",mode:"return_to_reserve" as const,expectedCount:2};
    expect(await reclaim(tx,actor,params,true)).toEqual({count:2});
    await expect(reclaim(tx,actor,params)).rejects.toThrow("count changed");
    expect(updateMany).not.toHaveBeenCalled();
  });
});
describe("applications and approvals",()=>{
  it("credits a team lead for their own admissions",()=>{
    expect(pickCredit([{id:"tl",role:"SUPERVISOR",teamMemberships:[{teamId:"t"}]}],"t")).toEqual({convertedByAgentId:"tl",convertedTeamId:"t"});
  });
  it("accepts interested students and booked counselling but excludes terminal stages",()=>{
    for(const latestInterest of ["INTERESTED","HIGHLY_INTERESTED","WANTS_COUNSELLING"]){
      expect(readyForForm({stage:"QUALIFIED_INTERESTED",latestInterest})).toBe(true);
      expect(readyForForm({stage:"ADMITTED",latestInterest})).toBe(false);
    }
    expect(readyForForm({stage:"COUNSELLING_BOOKED"})).toBe(true);
    expect(readyForForm({stage:"NEW"})).toBe(false);
  });
  it("normalizes the guardian number and validates fee and course",()=>{
    const valid={leadId:"a0000000-1111-4000-8000-123456789012",studentName:"Example",guardianName:"Parent",guardianPhoneE164:"9876543210",district:"Test",course:"JEE",coachingType:"PAID",committedFeeInr:"30000",entranceExamRank:null};
    expect(formSchema.parse(valid)).toMatchObject({committedFeeInr:30000,guardianPhoneE164:"+919876543210"});
    for(const patch of [{coachingType:"FREE"},{committedFeeInr:-1},{guardianPhoneE164:"123"},{course:"UNKNOWN"}])
      expect(formSchema.safeParse({...valid,...patch}).success).toBe(false);
  });
  it("requires TL verification then admin approval",()=>{
    for(const status of ["REJECTED","PENDING_TL","ADMIN_APPROVED"])expect(canApprove(status,"ADMIN")).toBe(false);
    expect(canApprove("TL_VERIFIED","SUPERVISOR")).toBe(false);
    expect(canApprove("TL_VERIFIED","ADMIN")).toBe(false);
    expect(canApprove("TL_VERIFIED","AUDITOR")).toBe(true);
    expect(canApprove("TL_VERIFIED","SUPER_ADMIN")).toBe(true);
  });
});
describe("credit and effort",()=>{
  it("uses receipt, form, connection, then owner and skips non-callers",()=>{
    const order=["receipt","form","connected","owner"];
    for(let i=0;i<4;i++)expect(pickCredit([caller("u","ADMIN"),...order.slice(i).map(id=>caller(id))],"team"))
      .toEqual({convertedByAgentId:order[i],convertedTeamId:"team"});
    expect(pickCredit([null],"team").convertedByAgentId).toBeNull();
  });
  it("keeps separate caller efforts across a transfer",()=>{
    const a={id:"a",name:"A"},b={id:"b",name:"B"};
    expect(effort([{agent:a,connectivityDisposition:"NO_ANSWER"},{agent:b,connectivityDisposition:"CONNECTED"}],
      [{bookedBy:b,status:"ATTENDED"}],[{assignedTo:b,status:"COMPLETED"}])).toMatchObject([
        {name:"A",attempts:1,connected:0,results:{NO_ANSWER:1}},{name:"B",connected:1,attended:1,followUps:1},
      ]);
  });
  it("combines credited revenue across teams without allocating uncredited students",()=>{
    const totals=byAgent([{agent:"a",team:"t",enrolled:1,revenue:2500},{agent:"a",team:"u",enrolled:1,revenue:0},{agent:null,team:null,enrolled:1,revenue:2500}]);
    expect([...totals.values()]).toEqual([{enrolled:2,revenue:2500}]);

  });
});
