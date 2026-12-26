"use client";
import {Effort,type Trail} from "@/components/Effort";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, GraduationCap, Search, PhoneCall, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

type Student = {
  id:string; leadId:string; student:string; code?:string|null; course:string; coaching:string; batch?:string;
  effort:Trail["effort"]; sourceFile?:string; credited?:string; admissionId:string;
  owner?:string; team?:string; confirmedBy:string; enrolledAt:string; calls:number; connected:number;
  lastCaller?:string; lastContact?:string; visited:boolean; approved:number;
};
type Result = {breakdown:{id?:string;name?:string;role?:string;count:number}[];total:number; pages:number; items:Student[]};
const date = (value:string) => new Date(value).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"});

export default function AdmissionsPage(){
  const [days,setDays] = useState("30");
  const [owner,setOwner] = useState("");
  const [q,setQ] = useState("");
  const [page,setPage] = useState(1);
  const [refresh,setRefresh] = useState(0);
  const [data,setData] = useState<Result|null>(null);
  const [error,setError] = useState("");
  useEffect(()=>{
    const p = new URLSearchParams(window.location.search);
    if(p.get("days")==="1") setDays("1");
    setOwner(p.get("owner") || "");
  },[]);
  useEffect(()=>{
    let active = true;
    setError(""); setData(null);
    const timer = setTimeout(()=>{
      const params = new URLSearchParams({days,q,page:String(page)});
      if(owner) params.set("owner",owner);
      apiFetch<Result>("/api/v1/admissions?"+params)
        .then(r=>{if(active) setData(r)})
        .catch(()=>{if(active) setError("Could not load admissions. Check your filters or retry.")});
    },200);
    return ()=>{active=false;clearTimeout(timer)};
  },[days,q,page,owner,refresh]);
  return <div className="mx-auto max-w-[1500px] space-y-5">
    <StudentIntake/>
    {data?.breakdown.length ? <details open className="crm-card p-4"><summary className="cursor-pointer font-semibold">Admissions by caller · {data.total} in selected period</summary>
    <div className="mt-3 flex flex-wrap gap-3">{data.breakdown.map(c=><div className="rounded-xl border p-3" key={c.id||"none"}>{c.name||"Uncredited"} · {c.role==="SUPERVISOR"?"Team Lead":c.role} <strong>{c.count}</strong></div>)}</div></details>:null}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold tracking-tight">Confirmed admissions</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Open a student to review calls, notes and the admission timeline.</p></div>
      <div className="flex gap-3 text-sm font-semibold text-blue-600 dark:text-blue-400">
        <Link href="/leads?view=pipeline">Student pipeline ↗</Link>
        <Link href="/payments">Review payments ↗</Link>
      </div>
    </header>
    <section className="crm-card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border-default)] p-4">
        <GraduationCap className="size-6 text-emerald-600"/>
        <strong className="mr-auto">{data?.total.toLocaleString("en-IN") ?? "…"} admissions</strong>
        {owner && <button className="text-xs text-blue-500" onClick={()=>{setOwner("");setPage(1)}}>Selected owner ×</button>}
        <label className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-default)] px-3 sm:w-72"><Search className="size-4"/>
          <input type="search" aria-label="Find admissions" className="h-10 min-w-0 flex-1 bg-transparent text-sm" maxLength={100} placeholder="Student, ID, course or owner" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}}/>
        </label>
        <select aria-label="Admission date range" className="h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm" value={days} onChange={e=>{setDays(e.target.value);setPage(1)}}>
          <option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All dates</option>
        </select>
        <button aria-label="Refresh admissions" className="p-2" onClick={()=>setRefresh(v=>v+1)}><RefreshCw className="size-4"/></button>
      </div>
      {error ? <ErrorNotice message={error} onRetry={()=>setRefresh(v=>v+1)}/> : !data ? <LoadingRows rows={5}/> : !data.items.length ?
        <p className="p-10 text-center text-sm">No admissions match these filters.</p> :
        data.items.map(r=><Link href={`/leads/${r.leadId}`} key={r.id} className="grid grid-cols-2 items-start gap-4 border-b border-[var(--border-default)] p-5 text-sm hover:bg-[var(--bg-subtle)] xl:grid-cols-[1.1fr_1fr_1.3fr_1fr_1fr_auto]">
          <div className="col-span-2 xl:col-span-1"><strong>{r.student}</strong><p className="text-xs text-[var(--text-muted)]">{r.code ? `${r.code} · ` : ""}{r.course} {r.batch}</p></div>
          <div><p className="text-xs text-[var(--text-muted)]">Current owner</p>{r.owner || "Unassigned"}<p className="text-xs">{r.team}</p></div>
          <div><p className="flex items-center gap-1 text-xs text-[var(--text-muted)]"><PhoneCall className="size-3"/>Before admission</p>{r.connected} connected / {r.calls} logged
            <p className="text-xs text-[var(--text-secondary)]">{r.lastContact ? "Last reached by " + r.lastCaller + " · " + date(r.lastContact) : "No connection recorded"}</p></div>
          <div><p className="text-xs text-[var(--text-muted)]">Approved receipts</p>{r.approved ? "₹"+r.approved.toLocaleString("en-IN") : "None recorded"}<p className="text-xs">{r.visited ? "Visit attended" : "No prior visit logged"}</p></div>
          <div><p className="text-xs text-[var(--text-muted)]">Confirmed · {r.coaching}</p><strong className="text-emerald-700 dark:text-emerald-400">{date(r.enrolledAt)}</strong><p className="text-xs">By {r.confirmedBy}</p></div>
          <ArrowUpRight className="hidden size-4 xl:block"/>
          <div className="col-span-full"><Effort item={r}/></div>
        </Link>)}
      {data && data.pages>1 && <div className="flex items-center justify-between p-4 text-sm">
        <button disabled={page<=1} className="disabled:opacity-40" onClick={()=>setPage(page-1)}>Previous</button>
        {page} / {data.pages}
        <button disabled={page>=data.pages} className="disabled:opacity-40" onClick={()=>setPage(page+1)}>Next</button>
      </div>}
    </section>
    <p className="text-xs text-[var(--text-muted)]">IST dates · Calls are self-reported. Ownership reflects current assignments. Approved receipts are shown per student.</p>
  </div>;
}

function StudentIntake(){
 const [show,setShow]=useState(false),[q,setQ]=useState(""),[error,setError]=useState(""),[share,setShare]=useState("");
 const [rows,setRows]=useState<{id:string;studentName:string;leadCode:string;stage:string}[]>([]);
 useEffect(()=>{apiFetch<{user:{role:string}}>("/api/v1/auth/me").then(x=>setShow(!["MARKETING","AUDITOR"].includes(x.user.role))).catch(()=>{});},[]);
 useEffect(()=>{
   let active=true;setRows([]);setShare("");setError("");
   if(q.trim().length<2)return;
   const timer=setTimeout(()=>apiFetch<{items:typeof rows}>("/api/v1/leads?pageSize=12&q="+encodeURIComponent(q.trim())).then(x=>{
    if(active)setRows(x.items.filter(y=>y.stage!=="ADMITTED"));
   }).catch(()=>{if(active)setError("Search failed")}),250);
   return ()=>{active=false;clearTimeout(timer)};
 },[q]);
 async function start(id:string,invite:boolean){
   if(!confirm(invite?"Student agreed to receive the form on WhatsApp? This replaces any previous link and marks the student interested.":"Confirm the student now wants admission and mark interested?"))return;
   setError("");setShare("");
   try{
    const result=await apiFetch<{url:string}>("/api/v1/admissions/start",{method:"POST",body:JSON.stringify({id,invite})});
    if(invite)setShare(result.url);else location.assign("/admissions/new?leadId="+id);
   }catch(e){setError(e instanceof Error?e.message:"Unable to start admission")}
 }
 if(!show)return null;
 return <section className="crm-card space-y-3 p-4"><h2 className="font-semibold">Start an admission · Returning students</h2>
 <input aria-label="Find returning student" placeholder="Student name, mobile or lead code" className="w-full rounded-lg border bg-transparent p-3" value={q} onChange={e=>setQ(e.target.value)}/>
 {rows.map(y=><div className="flex flex-wrap items-center gap-3 border-t py-2" key={y.id}>
 <span className="mr-auto">{y.studentName} · {y.leadCode}</span><button onClick={()=>start(y.id,false)} className="rounded-lg border p-2">Fill here</button>
 <button onClick={()=>start(y.id,true)} className="rounded-lg bg-emerald-700 p-2 text-white">Create WhatsApp link</button></div>)}
 {share&&<a className="block rounded-lg bg-emerald-700 p-3 text-center text-white" href={share} target="_blank" rel="noreferrer">Open WhatsApp and send form · valid 48 hours</a>}
 {error&&<p role="alert">{error}</p>}</section>
}
