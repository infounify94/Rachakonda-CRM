import { expect, it } from "vitest";
import { readTiming, readTimingEvent, validTiming } from "../src/lib/android-timing";

const t = { start: 100000, seconds: 15, end: 130000, ringing: 15 };
const message = JSON.stringify({ ...t, token: "one", type: "rscrm.call", fallbackReason: "" });

it("matches the active dial attempt only and preserves ringing separately", () => {
  expect(readTiming(message, "one", 150000)).toEqual(t);
  expect(readTiming(message, "two", 150000)).toBeNull();
  expect(readTiming("bad", "one", 150000)).toBeNull();
});

it("keeps ringing separate and allows a missing end", () => {
  expect(validTiming(t, 150000)).toBe(true);
  expect(validTiming({ ...t, end: 0, ringing: 0 }, 150000)).toBe(true);
  expect(validTiming({ ...t, seconds: 0, ringing: 30 }, 150000)).toBe(true);
});

it("rejects impossible, stale or future device observations", () => {
  for (const bad of [{ seconds: -1 }, { seconds: 40 }, { seconds: 2.5 }, { ringing: -1 }, { end: 99999 }, { end: 190000 }, { start: 160000 }]) {
    expect(validTiming({ ...t, ...bad }, 150000)).toBe(false);
  }
  expect(validTiming(t, 90000000)).toBe(false);
});

it("surfaces explicit Android fallback reasons cleanly", () => {
  const fb = JSON.stringify({ type: "rscrm.call", token: "abc", fallbackReason: "PERMISSION_DENIED" });
  expect(readTimingEvent(fb, "abc", 150000)).toEqual({ timing: null, fallbackReason: "PERMISSION_DENIED" });
  expect(readTimingEvent(fb, "wrong", 150000)).toBeNull();
});
