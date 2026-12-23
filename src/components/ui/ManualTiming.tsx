import {
  formatDurationCompact,
  isAndroidCrm,
  isStrictAndroidCrm,
  readTimingEvent,
  type DeviceTiming,
  type FallbackReason,
} from "@/lib/android-timing";
import { useEffect, useRef, useState } from "react";
import { formatIstDateTimeLocal } from "@/lib/date-ist";

const FALLBACK_LABELS: Record<FallbackReason, string> = {
  PERMISSION_DENIED: "Android blocked call-log permission on this phone",
  NO_MATCHING_LOG: "No matching outgoing call-log entry found",
  INTERRUPTED: "Call interrupted by another/incoming call",
  CANCELLED: "Call cancelled before dialing",
};

export function useManualTiming() {
  const [start, setStart] = useState("");
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [strictApp, setStrictApp] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<FallbackReason | null>(null);
  const [fallbackNote, setFallbackNote] = useState("");
  const active = useRef("");
  const [device, setDevice] = useState<DeviceTiming | null>(null);
  const [manualNotice, setManualNotice] = useState(false);

  const reset = () => {
    active.current = "";
    setDevice(null);
    setFallbackReason(null);
    setFallbackNote("");
    setManualNotice(false);
    setStart("");
    setMinutes("");
    setSeconds("");
  };

  useEffect(() => {
    setStrictApp(isStrictAndroidCrm());
    if (!isAndroidCrm()) return;
    const receive = (e: MessageEvent) => {
      if (!active.current || typeof e.data !== "string" || e.data.length > 512) return;
      const parsed = readTimingEvent(e.data, active.current);
      if (!parsed) return;
      active.current = "";
      if (parsed.timing) {
        setDevice(parsed.timing);
        setFallbackReason(null);
        setManualNotice(false);
      } else {
        setDevice(null);
        setFallbackReason(parsed.fallbackReason ?? "NO_MATCHING_LOG");
        setManualNotice(true);
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  function dial(number: string) {
    if (!isAndroidCrm() || !/^(?:[+]91|91|0)?[6-9][0-9]{9}$/.test(number)) return "tel:" + number;
    reset();
    active.current = crypto.randomUUID();
    return "rscrm://dial?" + new URLSearchParams({ number, token: active.current });
  }

  const duration = Number(minutes) * 60 + Number(seconds);

  function payload(connected: boolean) {
    if (device) {
      if (connected && device.seconds === 0) {
        throw new Error(
          "Android recorded 0s talk time (ringing/unanswered only). Mark this call Not connected.",
        );
      }
      if (!connected && device.seconds > 0) {
        throw new Error(
          "Android recorded real talk time. Confirm Connected or re-check the call outcome.",
        );
      }
      return {
        timingSource: "ANDROID_LOG" as const,
        reportedStart: new Date(device.start).toISOString(),
        reportedEnd: device.end ? new Date(device.end).toISOString() : undefined,
        connectedDurationSeconds: device.seconds,
        ringingSeconds: device.ringing ?? 0,
      };
    }

    if (strictApp) {
      if (!fallbackReason) {
        throw new Error("Tap Call inside the Android app to capture automatic call timing first.");
      }
      const combinedReason = [FALLBACK_LABELS[fallbackReason], fallbackNote.trim()]
        .filter(Boolean)
        .join(" — ")
        .slice(0, 160);
      return {
        timingSource: "ANDROID_FALLBACK" as const,
        fallbackReason: combinedReason,
        connectedDurationSeconds: 0,
      };
    }

    return {
      reportedStart: start ? new Date(start + "+05:30").toISOString() : undefined,
      connectedDurationSeconds: connected ? duration : 0,
    };
  }

  function fields(connected: boolean) {
    if (device) {
      const clock = (ms: number) =>
        new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" });
      const ringing = device.ringing ?? 0;
      return (
        <section
          className={`space-y-1.5 rounded-xl border p-3 text-xs ${
            device.seconds > 0
              ? "border-emerald-500/40 bg-emerald-50/70 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100"
              : "border-amber-500/40 bg-amber-50/70 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
          }`}
          role="status"
        >
          <div className="flex items-center justify-between gap-2">
            <strong>Android verified · No ringing in talk time</strong>
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold uppercase dark:bg-slate-900">
              Locked
            </span>
          </div>
          <p>
            Started {clock(device.start)} ·{" "}
            {device.end ? `Ended ${clock(device.end)}` : "End unavailable"}
          </p>
          <p className="font-semibold">
            Connected talk: {formatDurationCompact(device.seconds)}
            {ringing > 0 && (
              <span className="ml-2 font-normal opacity-80">
                (Ringing excluded: {formatDurationCompact(ringing)})
              </span>
            )}
          </p>
          {device.seconds === 0 && (
            <p className="text-[11px] font-medium">
              0s talk time detected — this was ringing/unanswered only. Save as Not connected.
            </p>
          )}
        </section>
      );
    }

    if (strictApp) {
      if (fallbackReason) {
        return (
          <fieldset className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-50/70 p-3 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
            <p className="font-semibold">
              Auto-timing fallback flagged: {FALLBACK_LABELS[fallbackReason]}
            </p>
            <p className="text-[11px] opacity-85">
              This call will be clearly marked as Fallback for your Team Lead &amp; Admin. Duration is not manually typed.
            </p>
            <input
              type="text"
              maxLength={100}
              value={fallbackNote}
              onChange={(e) => setFallbackNote(e.target.value)}
              placeholder="Optional note (e.g., SIM 2 used / dual-SIM prompt)"
              className="h-9 w-full rounded-lg border border-amber-400/60 bg-white px-2.5 text-xs text-slate-900 dark:bg-slate-950 dark:text-slate-100"
            />
          </fieldset>
        );
      }
      return (
        <section
          className="rounded-xl border border-blue-500/30 bg-blue-50/70 p-3 text-xs text-blue-950 dark:bg-blue-950/30 dark:text-blue-100"
          role="status"
        >
          <strong>Android automatic call timing required</strong>
          <p className="mt-1 text-[11px] opacity-85">
            Tap <strong>Call</strong> above. Start time, end time, and true connected talk duration (ringing excluded) fill automatically when you return. Manual duration entry is disabled on company Android devices.
          </p>
        </section>
      );
    }

    return (
      <fieldset className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 text-xs">
        {manualNotice && <p role="status">No matching call timing. Enter it manually.</p>}
        <label className="block font-semibold">
          Call started (IST)
          <input
            type="datetime-local"
            className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm font-normal"
            value={start}
            max={formatIstDateTimeLocal(new Date())}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        {connected && (
          <div className="grid grid-cols-2 gap-3">
            <label>
              Talk minutes
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={240}
                placeholder="Min"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm"
              />
            </label>
            <label>
              Seconds
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                placeholder="Sec"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm"
              />
            </label>
          </div>
        )}
        <p className="text-[var(--text-secondary)]">
          Browser mode (self-reported). Use the Rachakonda Android app for automatic ringing-free call timing.
        </p>
      </fieldset>
    );
  }

  const deviceConnected = device ? device.seconds > 0 : null;
  return { fields, reset, payload, dial, device, deviceConnected, strictApp, fallbackReason };
}
