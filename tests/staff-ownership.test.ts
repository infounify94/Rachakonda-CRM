import {describe,expect,it} from "vitest";
import type {UserRole} from "@prisma/client";
import {buildLeadScopeWhere,receiptScope} from "@/server/auth/rbac";
import {priorityLead} from "@/server/modules/leads/priority";
import {canDeleteStaff} from "@/lib/staff-policy";
import {reclaimFilter} from "@/server/modules/assignments/reclaim";

const actor=(role:UserRole,id="actor")=>({role,id,name:"test",email:"test@example.org",
  sessionId:"test",mustChangePassword:false,teamIds:["member"],ledTeamIds:["led"]});

describe("employee removal",()=>{
  it("blocks self deletion and removal of super admins",()=>{
    expect(canDeleteStaff(actor("ADMIN"),actor("TELECALLER"))).toBe(false);
    expect(canDeleteStaff(actor("SUPER_ADMIN"),actor("SUPER_ADMIN","other"))).toBe(false);
  });
  it("limits administrator deletion to super admins",()=>{
    expect(canDeleteStaff(actor("ADMIN"),actor("ADMIN","other"))).toBe(false);
    expect(canDeleteStaff(actor("SUPER_ADMIN"),actor("ADMIN","other"))).toBe(true);
  });
  it("blocks team leads and allows managers to remove ordinary employees",()=>{
    expect(canDeleteStaff(actor("SUPERVISOR"),actor("TELECALLER","other"))).toBe(false);
    expect(canDeleteStaff(actor("ADMIN"),actor("TELECALLER","other"))).toBe(true);
  });
});
describe("private work",()=>{
  it.each(["AUDITOR","MARKETING"] as const)("excludes priority students from %s",role=>{
    expect(buildLeadScopeWhere(actor(role))).toEqual({NOT:priorityLead});
  });
  it("keeps owner access and the separate approval workflow",()=>{
    expect(buildLeadScopeWhere(actor("TELECALLER"))).toEqual({assignedAgentId:"actor"});
    expect(buildLeadScopeWhere(actor("SUPER_ADMIN"))).toEqual({});
    expect(buildLeadScopeWhere(actor("ADMIN"))).toEqual({});
    expect(receiptScope(actor("AUDITOR"))).toEqual({});
    expect(receiptScope(actor("TELECALLER"))).toEqual({assignedAgentId:"actor"});
  });
  it("keeps unresolved dials out of absent-caller reclaim",()=>{
    expect(priorityLead.OR).toContainEqual({pendingDials:{some:{}}});
  });
  it("protects callbacks and applications against reclaim",()=>{
    expect(reclaimFilter("actor").NOT).toEqual(priorityLead);
    expect(priorityLead.OR).toEqual(expect.arrayContaining([{nextFollowUpAt:{not:null}},{admissionFormSubmittedAt:{not:null}}]));
  });
});
