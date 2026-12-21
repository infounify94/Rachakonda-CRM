import { useState } from "react";
import { formatIstDateTimeLocal } from "@/lib/date-ist";

export function useManualTiming() {
  const [start,setStart] = useState("");
  const [minutes,setMinutes] = useState("");
  const [seconds,setSeconds] = useState("");
  const reset = () => {setStart(""); setMinutes(""); setSeconds("")};
  const duration = Number(minutes)*60 + Number(seconds);
  function payload(connected:boolean) {
    return {
      reportedStart: start ? new Date(start + "+05:30").toISOString() : undefined,
      connectedDurationSeconds: connected ? duration : 0,
    };
  }
  function fields(connected:boolean) {
    return <fieldset className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 text-xs">
      <label className="block font-semibold">Call started (IST)
        <input type="datetime-local" className="mt-1 block h-10 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm font-normal" value={start} max={formatIstDateTimeLocal(new Date())} onChange={e=>setStart(e.target.value)}/>
      </label>
      {connected && <div className="grid grid-cols-2 gap-3">
        <label>Talk minutes<input type="number" inputMode="numeric" min={0} max={240} placeholder="Min" value={minutes} onChange={e=>setMinutes(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm"/></label>
        <label>Seconds<input type="number" inputMode="numeric" min={0} max={59} placeholder="Sec" value={seconds} onChange={e=>setSeconds(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-sm"/></label>
      </div>}
      <p className="text-[var(--text-secondary)]">Optional. Leave the time blank to use the time of entry. Duration is self-reported.</p>
    </fieldset>;
  }
  return { fields, reset, payload };
}
