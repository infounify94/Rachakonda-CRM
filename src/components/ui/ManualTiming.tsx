import { isAndroidCrm, readTiming, type DeviceTiming } from "@/lib/android-timing";
import { useEffect, useRef, useState } from "react";
import { formatIstDateTimeLocal } from "@/lib/date-ist";

export function useManualTiming() {
  const [start,setStart] = useState("");
  const [minutes,setMinutes] = useState("");
  const [seconds,setSeconds] = useState("");
  const active = useRef("");
  const [device,setDevice]=useState<DeviceTiming|null>(null);
  const [manualNotice,setManualNotice]=useState(false);
  const reset = () => {active.current="";setDevice(null);setManualNotice(false);setStart(""); setMinutes(""); setSeconds("")};
  useEffect(()=>{
    if(!isAndroidCrm()) return;
    const receive=(e:MessageEvent)=>{
      if(!active.current || typeof e.data!=="string" || e.data.length>512) return;
      let msg;
      try { msg=JSON.parse(e.data); } catch { return; }
      if(msg?.type!=="rscrm.call" || msg.token!==active.current) return;
      const captured=readTiming(e.data,active.current);
      active.current="";
      setDevice(captured);
      setManualNotice(!captured);
    };
    window.addEventListener("message",receive);
    return ()=>window.removeEventListener("message",receive);
  },[]);
  function dial(number:string) {
    if(!isAndroidCrm() || !/^(?:[+]91|91|0)?[6-9][0-9]{9}$/.test(number)) return "tel:"+number;
    reset();
    active.current=crypto.randomUUID();
    return "rscrm://dial?"+new URLSearchParams({number,token:active.current});
  }
  const duration = Number(minutes)*60 + Number(seconds);
  function payload(connected:boolean) {
    if(device) {
      if(!connected && device.seconds>0) throw new Error("Android reported talk time. Check the result or switch to manual timing.");
      return {
        timingSource:"ANDROID_LOG",
        reportedStart:new Date(device.start).toISOString(),
        reportedEnd:device.end ? new Date(device.end).toISOString() : undefined,
        connectedDurationSeconds:device.seconds,
      };
    }
    return {
      reportedStart: start ? new Date(start + "+05:30").toISOString() : undefined,
      connectedDurationSeconds: connected ? duration : 0,
    };
  }
  function fields(connected:boolean) {
    if(device) {
      const clock=(ms:number)=>new Date(ms).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"});
      return <section className="space-y-2 rounded-xl border border-emerald-500/40 p-3 text-sm" role="status">
        <strong>Android call log · IST</strong>
        <p>Started {clock(device.start)} · {device.end ? "Ended "+clock(device.end) : "End unavailable"}</p>
        <p>Talk time {Math.floor(device.seconds/60)}m {device.seconds%60}s</p>
        <button type="button" onClick={reset} className="min-h-11 font-semibold underline">Use manual timing</button>
      </section>;
    }
    return <fieldset className="space-y-2 rounded-xl bg-[var(--bg-subtle)] p-3 text-xs">
      {manualNotice && <p role="status">No matching call timing. Enter it manually.</p>}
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
  return { fields, reset, payload, dial };
}
