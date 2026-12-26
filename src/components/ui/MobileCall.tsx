import {useEffect,useState} from "react";
import Link from "next/link";
import {PhoneCall} from "lucide-react";
import {apiFetch} from "@/lib/client-api";

export async function recordDial(leadId:string,action:"DIAL"|"SKIP"|"CANCEL",target?:string,reason?:string){
 await apiFetch("/api/v1/dial-events",{method:"POST",body:JSON.stringify({leadId,action,target,reason})});
 window.dispatchEvent(new Event("dial-update"));
}
export function MobileCall({number,blocked,dial,leadId,target,onBusy}:{
 number:string;blocked?:boolean;dial:(phone:string)=>string;leadId:string;target:string;onBusy:(busy:boolean)=>void
}){
 const phone=number.replace(/\s/g,"");
 if(!/^\+?[0-9]{8,15}$/.test(phone))return <span className="text-xs">Calling unavailable</span>;
 return <button disabled={blocked} type="button" onClick={async()=>{
  onBusy(true);
  try{await recordDial(leadId,"DIAL",target);window.location.href=dial(phone)}
  catch(e){alert(e instanceof Error?e.message:"Could not record dial request. Try again.")}
  finally{onBusy(false)}
 }} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50"><PhoneCall className="size-4"/>Call</button>;
}

type Row={leadId:string;lead:{studentName:string};createdAt:string;target:"PRIMARY"|"GUARDIAN";agent:{name:string};mine:boolean};
type List={pending:Row[];events:{leadId:string;lead:{studentName:string};actor:{name:string};summary:string;createdAt:string}[]};
const stamp=(time:string)=>new Date(time).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
export function DialReview({current,report=false,onTarget}:{current?:string;report?:boolean;onTarget?:(t:Row["target"])=>void}){
 const [list,setList]=useState<List>(),[error,setError]=useState("");
 useEffect(()=>{
  let version=0;
  function refresh(){
   const n=++version;
   apiFetch<List>("/api/v1/dial-events"+(report?"":"?mine=1")).then(data=>{
    if(n!==version)return;
    setList(data);setError("");
    const row=data.pending.find(p=>p.leadId===current&&p.mine);
    if(row)onTarget?.(row.target);
   }).catch(()=>{if(n===version)setError("Unfinished calls could not be loaded.")});
  }
  refresh();window.addEventListener("dial-update",refresh);window.addEventListener("focus",refresh);
  return ()=>{version++;window.removeEventListener("dial-update",refresh);window.removeEventListener("focus",refresh)};
 },[current,report,onTarget]);
 if(error)return <p role="alert">{error}</p>;
 if(!list||(!list.pending.length&&!list.events.length))return null;
 return <section className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
 {list.pending.length>0&&<><strong>{list.pending.length} {list.pending.length===1?"dial request awaiting a result":"dial requests awaiting results"}</strong><p className="text-xs">Open the student to complete the result. A dial request alone does not count as a completed call.</p>
 <div className="max-h-52 overflow-auto">{list.pending.map(p=><div key={p.leadId+p.createdAt} className="flex flex-wrap items-center gap-2 border-t border-amber-200 py-2">
 <span className="mr-auto break-words">{p.lead.studentName} · {p.target} · {p.agent.name}<br/>{stamp(p.createdAt)}</span>
 {p.leadId!==current&&<Link className="rounded-lg bg-amber-900 px-3 py-2 text-white" href={p.mine?"/dialer?student="+p.leadId:"/leads/"+p.leadId}>{p.mine?"Finish result":"View student"}</Link>}
 {p.mine&&<button type="button" className="p-2 underline" onClick={async()=>{
  const reason=prompt("Only if you did not place the call, enter a reason. This is audited.");
  if(!reason)return;
  try{await recordDial(p.leadId,"CANCEL",p.target,reason)}catch(e){alert(e instanceof Error?e.message:"Update failed")}
 }}>Not placed</button>}
 </div>)}</div></>}
 {!!list.events.length&&<details><summary>Recent skips and cancellations · latest 50</summary>{list.events.map((e,i)=><div key={i} className="border-t py-2">{stamp(e.createdAt)} · {e.actor.name} · {e.lead.studentName}<p className="break-words">{e.summary}</p></div>)}</details>}
 </section>
}
