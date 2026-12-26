import {useEffect,useState,useRef} from "react";
import {isAndroidCrm} from "@/lib/android-timing";
import Link from "next/link";
import {PhoneCall} from "lucide-react";
import {apiFetch} from "@/lib/client-api";

export async function recordDial(leadId:string,action:"DIAL"|"SKIP"|"CANCEL",target?:string,reason?:string){
 await apiFetch("/api/v1/dial-events",{method:"POST",body:JSON.stringify({leadId,action,target,reason})});
 window.dispatchEvent(new Event("dial-update"));
}
function Sheet({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
 return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close()}}
   className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-5 text-left text-slate-900 shadow-2xl backdrop:bg-slate-950/60">
  <h2 className="mb-3 text-lg font-bold">{title}</h2>{children}
 </dialog>
}

export function ReasonSheet({student,action,close,submit,dirty=false,pending=false,onResult}:{
 student:string;action:"SKIP"|"CANCEL";close:()=>void;submit:(reason:string)=>Promise<void>;dirty?:boolean;pending?:boolean;onResult?:()=>void
}){
 const [choice,setChoice]=useState(""),[custom,setCustom]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const skip=action==="SKIP";
 const reason=choice==="Other"?custom.trim():choice;
 const choices=skip?["Try later","Check student details","Need help from team lead","Other"]:["Phone did not open","Cancelled before dialing","Wrong number selected","Other"];
 return <Sheet title={skip?"Skip this student?":"Call not placed?"} close={()=>{if(!busy)close()}}>
 <p className="mb-1 break-words font-semibold">{student}</p>
 <p className="mb-4 text-sm text-slate-600">{skip?(pending?"You can finish this call later in Call history.":"This student stays assigned to you."):"Choose this only if you never placed the call."} {dirty&&"Skipping discards unsaved entries."}</p>
 {onResult&&<button type="button" disabled={busy} className="mb-3 min-h-11 w-full rounded-xl bg-emerald-700 text-sm font-semibold text-white" onClick={onResult}>Record call result</button>}
 <div className="space-y-2">{choices.map(c=><button type="button" disabled={busy} aria-pressed={choice===c} key={c} onClick={()=>setChoice(c)}
 className={"min-h-11 w-full rounded-xl border px-3 text-left text-sm font-medium "+(choice===c?"border-blue-600 bg-blue-50 text-blue-800":"border-slate-200")}>{c}</button>)}</div>
 {choice==="Other"&&<textarea aria-label="Reason" maxLength={200} placeholder="Enter a reason" value={custom} onChange={e=>setCustom(e.target.value)} className="mt-2 w-full rounded-lg border p-2"/>}
 {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
 <div className="mt-5 flex gap-2"><button type="button" disabled={busy} className="min-h-11 flex-1 rounded-xl border font-medium" onClick={close}>Back</button>
 <button type="button" className="min-h-11 flex-1 rounded-xl bg-blue-700 font-semibold text-white disabled:opacity-40" disabled={busy||reason.length<3}
 onClick={async()=>{setBusy(true);try{await submit(reason);close()}catch(e){setError(e instanceof Error?e.message:"Please retry.");setBusy(false)}}}>{busy?"Saving…":skip?"Skip":"Not placed"}</button></div>
 </Sheet>
}

export function MobileCall({number,blocked,dial,leadId,target,onBusy,pending=false}:{
 number:string;blocked?:boolean;pending?:boolean;dial:(phone:string)=>string;leadId:string;target:string;onBusy:(busy:boolean)=>void
}){
 const [ready,setReady]=useState(""),[error,setError]=useState("");
 const phone=number.replace(/[^0-9+]/g,"");
 if(!/^\+?[0-9]{8,15}$/.test(phone)||/[xX*•]/.test(number))return <span className="text-xs">Calling unavailable</span>;
 const close=()=>{setReady("");setError("")};
 return <><button disabled={blocked} type="button" onClick={async()=>{
  if(isAndroidCrm()&&location.pathname!=="/dialer"){
   location.assign("/dialer?student="+leadId+"&target="+target);return;
  }
  if(pending){setReady(leadId);return}
  onBusy(true);
  try{await recordDial(leadId,"DIAL",target);setReady(leadId)}
  catch(e){setError(e instanceof Error?e.message:"Could not record dial request. Try again.")}
  finally{onBusy(false)}
 }} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50"><PhoneCall className="size-4"/>Call</button>
 {ready===leadId&&<Sheet title={target==="GUARDIAN"?"Call parent":"Call student"} close={close}>
 <p className="mb-2 text-xl font-bold">{number}</p><p className="mb-4 text-sm text-slate-600">This request is pending. If you already called, go back and save the result. Otherwise open your phone.</p>
 <a href={`tel:${phone}`} onClick={e=>{e.currentTarget.href=dial(phone);setTimeout(close,0)}} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 font-semibold text-white"><PhoneCall size={18}/>Open phone</a>
 <button type="button" onClick={close} className="mt-2 min-h-11 w-full text-sm">Back to call result</button></Sheet>}
 {error&&<Sheet title="Call needs attention" close={close}><p>{error}</p><button type="button" className="mt-4 min-h-11 w-full rounded-xl bg-blue-700 text-white" onClick={close}>Back</button></Sheet>}</>;
}

type Row={leadId:string;lead:{studentName:string};createdAt:string;target:"PRIMARY"|"GUARDIAN";agent:{name:string};mine:boolean};
type List={pending:Row[];events:{leadId:string;lead:{studentName:string};actor:{name:string};summary:string;createdAt:string}[]};
const stamp=(time:string)=>new Date(time).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"});
export function DialReview({current,report=false,onTarget,onPending}:{current?:string;report?:boolean;onTarget?:(t:Row["target"])=>void;onPending?:(id:string)=>void}){
 const [cancel,setCancel]=useState<Row>();
 const [list,setList]=useState<List>(),[error,setError]=useState("");
 useEffect(()=>{
  let version=0;
  function refresh(){
   const n=++version;
   apiFetch<List>("/api/v1/dial-events"+(report?"":"?mine=1")).then(data=>{
    if(n!==version)return;
    setList(data);setError("");
    const row=data.pending.find(p=>p.leadId===current&&p.mine);
    onPending?.(row?.leadId??"");
    if(row)onTarget?.(row.target);
   }).catch(()=>{if(n===version)setError("Unfinished calls could not be loaded.")});
  }
  refresh();window.addEventListener("dial-update",refresh);window.addEventListener("focus",refresh);
  return ()=>{version++;window.removeEventListener("dial-update",refresh);window.removeEventListener("focus",refresh)};
 },[current,report,onTarget,onPending]);
 if(error)return <p role="alert">{error}</p>;
 if(!list||(!list.pending.length&&!list.events.length))return null;
 return <section className="my-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
 {list.pending.length>0&&<><strong>{list.pending.length} {list.pending.length===1?"dial request awaiting a result":"dial requests awaiting results"}</strong><p className="text-xs">Open the student to complete the result. A dial request alone does not count as a completed call.</p>
 <div className="max-h-52 overflow-auto">{list.pending.map(p=><div key={p.leadId+p.createdAt} className="flex flex-wrap items-center gap-2 border-t border-amber-200 py-2">
 <span className="mr-auto break-words">{p.lead.studentName} · {p.target} · {p.agent.name}<br/>{stamp(p.createdAt)}</span>
 {p.leadId!==current&&<Link className="rounded-lg bg-amber-900 px-3 py-2 text-white" href={p.mine?"/dialer?student="+p.leadId:"/leads/"+p.leadId}>{p.mine?"Finish result":"View student"}</Link>}
 {p.mine&&<button type="button" className="min-h-11 px-2 underline" onClick={()=>setCancel(p)}>Not placed</button>}
 </div>)}</div></>}
 {cancel&&<ReasonSheet action="CANCEL" student={cancel.lead.studentName} close={()=>setCancel(undefined)} submit={reason=>recordDial(cancel.leadId,"CANCEL",cancel.target,reason)}/>}
 {!!list.events.length&&<details><summary>Recent skips and cancellations · latest 50</summary>{list.events.map((e,i)=><div key={i} className="border-t py-2">{stamp(e.createdAt)} · {e.actor.name} · {e.lead.studentName}<p className="break-words">{e.summary}</p></div>)}</details>}
 </section>
}
