import { describe, expect, it } from "vitest";
import { allocate, selectBestAgentForLead, type AgentCandidate } from "@/server/modules/assignments/assignment-engine";

const agents: AgentCandidate[] = [
  {
    id: "a1",
    name: "Ananya",
    maxActiveLeads: 50,
    activeLeadCount: 50, // At full capacity
    preferredLanguages: ["Telugu", "English"],
    teamId: "t1",
    lastAssignedAt: new Date("2026-01-01T08:00:00Z"),
  },
  {
    id: "a2",
    name: "Rahul",
    maxActiveLeads: 50,
    activeLeadCount: 15,
    preferredLanguages: ["Hindi", "English"],
    teamId: "t1",
    lastAssignedAt: new Date("2026-01-01T09:00:00Z"),
  },
  {
    id: "a3",
    name: "Divya",
    maxActiveLeads: 50,
    activeLeadCount: 22,
    preferredLanguages: ["Telugu", "English"],
    teamId: "t1",
    lastAssignedAt: new Date("2026-01-01T10:00:00Z"),
  },
];

describe("selectBestAgentForLead", () => {
  it("never assigns a DNC or call-suppressed lead", () => {
    expect(
      selectBestAgentForLead(
        { preferredLanguage: "Telugu", isDnc: true, allowCall: true },
        agents,
        "ROUND_ROBIN",
      ),
    ).toBeNull();
  });

  it("skips agents at maxActiveLeads capacity", () => {
    const chosen = selectBestAgentForLead(
      { preferredLanguage: "English", isDnc: false, allowCall: true },
      agents,
      "ROUND_ROBIN",
    );
    expect(chosen?.id).toBe("a2");
  });

  it("matches preferred language when mode is LANGUAGE_BASED", () => {
    const chosen = selectBestAgentForLead(
      { preferredLanguage: "Telugu", isDnc: false, allowCall: true },
      agents,
      "LANGUAGE_BASED",
    );
    expect(chosen?.id).toBe("a3");
  });
});

describe("allocation batches", () => {
  const options = {actorId:"manager", leadIds:["1","2","3","4"], mode:"ROUND_ROBIN" as const, reason:"Test"};
  function setup(reserved: string | null = null, owner: string | null = null, protectedLead=false) {
    const updates: unknown[] = [];
    const callbacks: unknown[] = [];
    const tx = {
      lead: {
        findMany: async ({select}:{select?:unknown}) => select ? (protectedLead ? options.leadIds.map(id=>({id})) : []) : options.leadIds.map(id => ({
          id, stage:"NEW", isDnc:false, allowCall:true, assignedTeamId:reserved, assignedAgentId:owner,
        })),
        update: async (data:unknown) => updates.push(data),
      },
      user: {findMany: async () => agents.map((a,i)=>({
        ...a, assignmentsTo:[], _count:{assignedLeads:a.activeLeadCount},
        teamMemberships:[{teamId:i===2 ? "t2":"t1"}],
      }))},
      leadAssignment: {create: async (data:unknown) => updates.push(data)},
      auditLog: {create: async (data:unknown) => updates.push(data)},
      counsellingBooking:{updateMany:async()=>({count:0})},
      followUpTask: {updateMany: async (data:unknown) => callbacks.push(data)},
    } as unknown as Parameters<typeof allocate>[0];
    return {tx,updates,callbacks};
  }
  it("previews without writes and rotates even with unequal starting loads", async () => {
    const {tx,updates}=setup();
    const preview=await allocate(tx,{...options,dryRun:true});
    expect(preview.assigned.map(a=>a.agentId)).toEqual(["a2","a3","a2","a3"]);
    expect(updates).toHaveLength(0);
    expect(await allocate(tx,options)).toEqual(preview);
    expect(updates).toHaveLength(12);
  });
  it("keeps team reservations and leaves unmatched students unassigned",async()=>{
    expect((await allocate(setup("t2").tx,options)).assigned.map(a=>a.agentId)).toEqual(Array(4).fill("a3"));
    expect((await allocate(setup("t9").tx,options)).skipped).toHaveLength(4);
  });
  it("never overwrites a newly claimed lead and transfers pending callbacks on explicit reassignment",async()=>{
    const {tx,callbacks,updates}=setup("t1","a2",true);
    expect((await allocate(tx,{...options,pool:"unassigned"})).skipped).toHaveLength(4);
    expect(updates).toHaveLength(0);
    expect((await allocate(tx,{...options,pool:"owned"})).skipped).toHaveLength(4);
    expect(callbacks).toHaveLength(0);
    await allocate(tx,{...options,pool:"owned",priorityHandoff:true});
    expect(callbacks).toHaveLength(4);
    expect(callbacks[0]).toEqual({where:{leadId:"1",status:"PENDING"},data:{assignedToId:"a3"}});
  });
});
