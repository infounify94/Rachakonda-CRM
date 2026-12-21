"use client";
import {useRef,useState} from "react";
import {createPortal} from "react-dom";
import {apiFetch} from "@/lib/client-api";

export function Reclaim({id,name,done}:{id:string;name:string;done:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [visible,show]=useState(false);
  const [mode,setMode]=useState("return_to_reserve");
  const [count,setCount]=useState<number>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [reason,setReason]=useState("Caller absent");
  async function run(preview:boolean){
    setBusy(true);setError("");
    if(preview){show(true);setCount(undefined)}
    try{
      const res=await apiFetch<{count:number}>("/api/v1/assignments/reclaim",{method:"POST",body:JSON.stringify({
        fromAgentId:id,mode,reason:preview?"Preview":reason,preview,expectedCount:preview?undefined:count})});
      if(preview)setCount(res.count);
      else {dialog.current?.close();done()}
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  return <>
    <button type="button" className="block py-1 text-xs font-medium text-blue-600" onClick={()=>run(true)}>Reclaim Untouched</button>
    {visible && createPortal(<dialog ref={el=>{dialog.current=el;if(el&&!el.open)el.showModal()}} onClose={()=>show(false)}
      aria-label="Reclaim untouched students" className="m-auto w-[92vw] max-w-md rounded-2xl bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] backdrop:bg-black/40">
      <h2 className="font-semibold">Reclaim from {name}</h2>
      <p className="my-3 text-sm">{count===undefined?busy?"Checking eligibility…":"Preview unavailable":count+" eligible students"} · Saved outcomes and pending callbacks stay with the caller.</p>
      <select aria-label="Destination" disabled={busy} className="w-full rounded-lg border p-3" value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="return_to_reserve">Return to reserve</option><option value="reassign_team_rr">Round robin within each team</option>
      </select>
      <label className="my-3 block text-sm">Reason<input className="mt-1 w-full rounded-lg border p-3" value={reason} maxLength={255} onChange={e=>setReason(e.target.value)}/></label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="mt-4 flex justify-end gap-4"><button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
      <button type="button" disabled={!count||busy||reason.trim().length<2} onClick={()=>run(false)} className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-40">Confirm {count ?? ""}</button></div>
    </dialog>,document.body)}
  </>;
}
