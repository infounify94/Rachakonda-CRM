import { describe, expect, it, vi } from "vitest";
import { queueFilter, queueOrder } from "@/server/modules/calls/queue";
import { validateDispositionOutcome } from "@/server/modules/calls/disposition";
import { dispositionSchema, saveOutcome } from "@/server/modules/calls/save-outcome";

vi.mock("@/server/modules/audit", () => ({ writeAuditLog: async () => {} }));

describe("manual mobile calls", () => {
  const now = new Date("2026-12-20T05:30:00Z");
  it("selects due callbacks before fresh leads without including blocked students", () => {
    expect(queueFilter(false, now)).toMatchObject({
      isDnc: false, allowCall: true,
      stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
      OR: [{ nextFollowUpAt: null, latestConnectivity: null }, { nextFollowUpAt: { lte: now } }],
    });
    expect(queueFilter(true, now).OR).toHaveLength(1);
    expect(queueOrder[0]).toEqual({ nextFollowUpAt: { sort: "asc", nulls: "last" } });
  });

  it("requires saved outcomes before releasing another batch", async () => {
    const { studentFilters } = await import("@/server/modules/leads/pipeline");
    expect(studentFilters.remaining).toMatchObject({
      isDnc:false, allowCall:true, latestConnectivity:null,
      stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]},
    });
    expect(studentFilters.attempted).toEqual({latestConnectivity:{not:null}});
    expect(studentFilters.reserve).toMatchObject({stage:"NEW",assignedAgentId:null,totalCallAttempts:0});
  });

  function setup(endedAt:Date|null=null, connectedDurationSeconds=0) {
    const tx = {
      followUpTask: { updateMany: vi.fn(), create: vi.fn(), findFirst: vi.fn() },
      callRecord: { update: vi.fn() }, lead: { update: vi.fn() },
    };
    const call = { id: "test", provider: "manual", isSandbox: false, startedAt: now,
      endedAt, connectedDurationSeconds, leadId: "student", lead: { totalCallAttempts: 1, assignedAgentId: "agent" } };
    const save = (raw: unknown) => {
      const input = dispositionSchema.parse(raw);
      return saveOutcome(tx as unknown as Parameters<typeof saveOutcome>[0],
        call as unknown as Parameters<typeof saveOutcome>[1], "agent", input, validateDispositionOutcome(input));
    };
    return { tx, save };
  }

  it("does not leave a callback on a declined student", async () => {
    const { tx, save } = setup();
    await save({ connectivityDisposition: "CONNECTED", interestDisposition: "NOT_INTERESTED", followUpDueAt: "2030-01-01T10:00:00Z" });
    expect(tx.followUpTask.create).not.toHaveBeenCalled();
    expect(tx.followUpTask.updateMany).toHaveBeenCalledWith({ where: { leadId: "student", status: "PENDING" }, data: { status: "CANCELLED" } });
  });
  it("keeps a requested callback with the interested student", async () => {
    const { tx, save } = setup();
    await save({ connectivityDisposition: "CONNECTED", interestDisposition: "INTERESTED", followUpDueAt: "2030-01-01T10:00:00Z" });
    expect(tx.followUpTask.create).toHaveBeenCalledTimes(1);
    expect(tx.lead.update.mock.calls[0][0].data.stage).toBe("QUALIFIED_INTERESTED");
  });

  it("records a manual result without pretending to measure duration", async () => {
    const { tx, save } = setup();
    await save({ connectivityDisposition: "CONNECTED", interestDisposition: "INTERESTED", connectedDurationSeconds: 90 });
    expect(tx.callRecord.update.mock.calls[0][0].data.connectedDurationSeconds).toBe(0);
    expect(tx.followUpTask.updateMany.mock.calls[0][0]).toMatchObject({
      where: { leadId: "student", assignedToId: "agent", dueAt: { lte: now } }, data: { status: "COMPLETED" },
    });
    expect(tx.lead.update.mock.calls[0][0].data.nextFollowUpAt).toBeNull();
  });

  it.each([null, new Date(now.getTime()+110000)])("keeps the observed end separate from submission time (%s)",async endedAt=>{
    const {tx,save}=setup(endedAt,90);
    await save({connectivityDisposition:"CONNECTED", interestDisposition:"INTERESTED",
      timingSource:"ANDROID_LOG",reportedStart:now.toISOString(),reportedEnd:endedAt?.toISOString(),
      connectedDurationSeconds:90});
    expect(tx.callRecord.update.mock.calls[0][0].data).toMatchObject({endedAt,connectedDurationSeconds:90});
  });

  it("schedules a retry after no answer", async () => {
    const { tx, save } = setup();
    await save({ connectivityDisposition: "NO_ANSWER" });
    expect(tx.followUpTask.create).toHaveBeenCalledOnce();
    expect(tx.callRecord.update.mock.calls[0][0].data.callStatus).toBe("MISSED");
  });

  it("cancels contact after a do-not-contact request", async () => {
    const { tx, save } = setup();
    await save({ connectivityDisposition: "CONNECTED", interestDisposition: "DO_NOT_CONTACT", followUpDueAt: now.toISOString() });
    expect(tx.followUpTask.create).not.toHaveBeenCalled();
    expect(tx.lead.update.mock.calls[0][0].data).toMatchObject({ isDnc: true, allowCall: false });
  });
});
