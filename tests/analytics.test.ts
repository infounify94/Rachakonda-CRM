import { describe, expect, it } from "vitest";
import {
  build7x24Heatmap,
  buildDayWiseCallingTrend,
  buildDurationBuckets,
  buildFollowUpAgeing,
  buildHourlyConnectRate,
  buildRepeatCallAnalysis,
  computeBreakAdherence,
  computeFirstContactSla,
} from "@/server/modules/analytics/compute-metrics";

describe("Advanced Analytics Metrics", () => {
  it("buckets connected call durations accurately", () => {
    const buckets = buildDurationBuckets([15, 45, 119, 120, 300, 420]);
    expect(buckets[0].count).toBe(1); // < 30s
    expect(buckets[1].count).toBe(2); // 30s-2m
    expect(buckets[2].count).toBe(2); // 2m-5m
    expect(buckets[3].count).toBe(1); // > 5m
  });

  it("flags OpDesk-style break adherence at 80% warning and 100% breached", () => {
    expect(computeBreakAdherence(20, 45).state).toBe("OK");
    expect(computeBreakAdherence(36, 45).state).toBe("WARNING");
    expect(computeBreakAdherence(46, 45).state).toBe("BREACHED");
  });

  it("calculates 15-minute first-contact SLA accurately", () => {
    const t0 = new Date("2026-12-12T10:00:00Z");
    const sla = computeFirstContactSla(
      [
        { assignedAt: t0, firstContactedAt: new Date("2026-12-12T10:10:00Z") }, // within 15m
        { assignedAt: t0, firstContactedAt: new Date("2026-12-12T10:30:00Z") }, // missed
        { assignedAt: t0, firstContactedAt: null }, // missed
      ],
      15,
    );
    expect(sla.withinSla).toBe(1);
    expect(sla.evaluated).toBe(3);
    expect(sla.slaPct).toBe(33.3);
  });

  it("aggregates 7x24 IST heatmap connect rates", () => {
    // 2026-12-12 05:00 UTC = 10:30 AM IST (Saturday)
    const rows = build7x24Heatmap([
      { startedAt: new Date("2026-12-12T05:00:00Z"), isConnected: true },
      { startedAt: new Date("2026-12-12T05:15:00Z"), isConnected: false },
    ]);
    const sat = rows.find((r) => r.dayLabel === "Sat");
    expect(sat?.cells[10].attempts).toBe(2);
    expect(sat?.cells[10].connected).toBe(1);
    expect(sat?.cells[10].connectRatePct).toBe(50);
  });

  it("computes day-wise calling trend and hourly connect rates", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    const calls = [
      { startedAt: new Date("2026-12-12T05:00:00Z"), isConnected: true, connectedDurationSeconds: 180 },
      { startedAt: new Date("2026-12-12T05:15:00Z"), isConnected: false, connectedDurationSeconds: 0 },
    ];
    const daily = buildDayWiseCallingTrend(calls, now, 3);
    expect(daily).toHaveLength(3);
    expect(daily[2].attempts).toBe(2);
    expect(daily[2].connected).toBe(1);
    expect(daily[2].talkMinutes).toBe(3);

    const hourly = buildHourlyConnectRate(calls);
    const hr10 = hourly.find((h) => h.hour === 10);
    expect(hr10?.attempts).toBe(2);
    expect(hr10?.connectRatePct).toBe(50);
  });

  it("analyzes repeat call attempts and follow-up ageing", () => {
    const repeat = buildRepeatCallAnalysis([
      { leadId: "l1", startedAt: new Date("2026-12-10T05:00:00Z"), isConnected: false, isInterested: false },
      { leadId: "l1", startedAt: new Date("2026-12-11T05:00:00Z"), isConnected: true, isInterested: true },
      { leadId: "l1", startedAt: new Date("2026-12-12T05:00:00Z"), isConnected: true, isInterested: false },
    ]);
    expect(repeat[0].attempts).toBe(1);
    expect(repeat[0].connected).toBe(0);
    expect(repeat[1].connected).toBe(1);
    expect(repeat[1].interested).toBe(1);
    expect(repeat[2].attempts).toBe(1);

    const now = new Date("2026-12-12T10:00:00Z");
    const ageing = buildFollowUpAgeing(
      [
        { status: "PENDING", dueAt: new Date("2026-12-13T10:00:00Z") },
        { status: "PENDING", dueAt: new Date("2026-12-11T10:00:00Z") },
        { status: "PENDING", dueAt: new Date("2026-12-08T10:00:00Z") },
        { status: "PENDING", dueAt: new Date("2026-12-01T10:00:00Z") },
        { status: "COMPLETED", dueAt: new Date("2026-12-01T10:00:00Z") },
      ],
      now,
    );
    expect(ageing.map((b) => b.count)).toEqual([1, 1, 1, 1]);
  });
});
