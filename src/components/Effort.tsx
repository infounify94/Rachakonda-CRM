"use client";
import type {effort} from "@/server/modules/admissions/effort";
import {formatEnumLabel} from "@/lib/crm-constants";
import {useState} from "react";
import {apiFetch} from "@/lib/client-api";

export interface Trail {
  sourceFile?:string|null; effort:ReturnType<typeof effort>; credited?:string|null; approved:number; admissionId?:string;
}
export function Effort({item}:{item:Trail}){
  return <div className="space-y-1 break-words text-xs leading-5">
    <p className="font-medium">Source · {item.sourceFile||"No import file"}</p>
    {item.effort.map((r,i)=><div key={i}><b>{r.name}</b> · {r.attempts} attempts · {r.connected} connected
      {Object.entries(r.results).map(([key,n])=><span key={key}> · {n} {formatEnumLabel(key)}</span>)}
      {!!r.followUps && <> · {r.followUps} follow-ups</>}
      {!!r.visits && <> · {r.visits} visits booked · {r.attended} attended</>}
    </div>)}
    {item.admissionId && <p className="font-semibold text-emerald-700 dark:text-emerald-400">Enrolled · {item.credited?"Credited to "+item.credited:"Unattributed"} · ₹{item.approved.toLocaleString("en-IN")} approved</p>}
  </div>
}

export function CreditEditor({id,done}:{id:string;done:()=>void}){
  const [users,setUsers]=useState<{name:string;id:string;role:string}[]>([]);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  return <details className="mt-2 text-sm" onToggle={e=>{
    if(e.currentTarget.open&&!users.length)apiFetch<{users:typeof users}>("/api/v1/users").then(r=>setUsers(r.users.filter(u=>["TELECALLER","SUPERVISOR"].includes(u.role)))).catch(e=>setError(e.message));
  }}><summary className="cursor-pointer text-blue-600">Change conversion credit</summary>
    <form className="mt-2 grid gap-2" onSubmit={async e=>{
      e.preventDefault();setSaving(true);setError("");
      const values=Object.fromEntries(new FormData(e.currentTarget));
      try{
        await apiFetch("/api/v1/admissions/credit",{method:"PATCH",body:JSON.stringify({id,...values})});done();
      }catch(e){setError((e as Error).message)}finally{setSaving(false)}
    }}>
      <select name="convertedByAgentId" aria-label="Credit recipient" required defaultValue="" className="rounded-lg border p-2"><option value="">Choose telecaller</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select>
      <input name="reason" placeholder="Reason for change" required minLength={3} maxLength={255} className="rounded-lg border p-2"/>
      {error&&<p role="alert">{error}</p>}<button disabled={saving} className="rounded-lg bg-blue-700 p-2 text-white">Save audited change</button>
    </form></details>;
}
