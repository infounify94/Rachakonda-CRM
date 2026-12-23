export type DeviceTiming = { start: number; seconds: number; end: number; ringing?: number };
export type FallbackReason = "PERMISSION_DENIED" | "NO_MATCHING_LOG" | "INTERRUPTED" | "CANCELLED";

export function validTiming(t: DeviceTiming, now = Date.now()) {
  const ringing = t.ringing ?? 0;
  return [t.start, t.seconds, t.end, ringing].every(Number.isSafeInteger)
    && t.start > 0 && t.start <= now && now - t.start <= 86400000
    && t.seconds >= 0 && t.seconds <= 14400
    && ringing >= 0 && ringing <= 14400
    && (t.end === 0 || (t.end >= t.start && t.end <= now && t.end - t.start <= 14700000))
    && t.start + t.seconds * 1000 <= (t.end || now) + 1000;
}

export function readTiming(data: unknown, token: string, now = Date.now()): DeviceTiming | null {
  if (!token || typeof data !== "string" || data.length > 512) return null;
  try {
    const t = JSON.parse(data);
    if (t?.type !== "rscrm.call" || t.token !== token || !validTiming(t, now)) return null;
    const ringing = Number.isSafeInteger(t.ringing) && t.ringing >= 0 && t.ringing <= 14400 ? t.ringing : 0;
    return ringing > 0
      ? { start: t.start, seconds: t.seconds, end: t.end, ringing }
      : { start: t.start, seconds: t.seconds, end: t.end };
  } catch {
    return null;
  }
}

export function readTimingEvent(
  data: unknown,
  token: string,
  now = Date.now(),
): { timing: DeviceTiming | null; fallbackReason?: FallbackReason } | null {
  if (!token || typeof data !== "string" || data.length > 512) return null;
  try {
    const t = JSON.parse(data);
    if (t?.type !== "rscrm.call" || t.token !== token) return null;
    if (
      t.fallbackReason === "PERMISSION_DENIED" ||
      t.fallbackReason === "NO_MATCHING_LOG" ||
      t.fallbackReason === "INTERRUPTED" ||
      t.fallbackReason === "CANCELLED"
    ) {
      return { timing: null, fallbackReason: t.fallbackReason };
    }
    const timing = readTiming(data, token, now);
    if (!timing) return { timing: null, fallbackReason: "NO_MATCHING_LOG" };
    return { timing };
  } catch {
    return null;
  }
}

export function isAndroidCrm() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("RachakondaAndroid/1");
}

export function isStrictAndroidCrm() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("RachakondaAndroid/2");
}

export function formatDurationCompact(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}
