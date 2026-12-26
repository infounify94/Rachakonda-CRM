import {describe,it,expect} from "vitest";
import {periodBounds,canCreateEmployee} from "../src/lib/activity";
describe("IST employee reports",()=>{
 it("uses Indian midnight",()=>expect(periodBounds("2026-12-26","day")?.gte.toISOString()).toBe("2026-12-25T18:30:00.000Z"));
 it("starts weeks on Monday",()=>expect(periodBounds("2027-01-03","week")?.gte.toISOString()).toBe("2026-12-27T18:30:00.000Z"));
 it("includes leap days",()=>expect(periodBounds("2024-02-15","month")?.lt.toISOString()).toBe("2024-02-29T18:30:00.000Z"));
 it("rejects invalid dates",()=>expect(periodBounds("2026-02-29","day")).toBeNull());
 it("limits department hiring",()=>{
  for(const role of ["TELECALLER","SUPERVISOR"])expect(canCreateEmployee("COUNSELLOR",role)).toBe(true);
  for(const role of ["SUPER_ADMIN","ADMIN","COUNSELLOR","AUDITOR","MARKETING"])expect(canCreateEmployee("COUNSELLOR",role)).toBe(false);
 });
});
