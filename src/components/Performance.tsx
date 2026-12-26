 "use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {RefreshCw,ChevronRight} from "lucide-react";
import {apiFetch} from "@/lib/client-api";
import {ROLE_LABELS} from "@/lib/crm-constants";
import type {UserRole} from "@prisma/client";
type Summary={students:number;trend:{day:string;calls:number}[];staff:{name:string;id:string;role:UserRole;deletedAt:string|null}[];total:number;connected:number;minutes:number;events:number;admitted:number;assigned:number;reminders:number};
type Details={rows:{time:string;text:string;who:string;href?:string}[];more:boolean};
const when=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const control="min-w-0 max-w-full rounded-lg border border-slate-300 bg-[var(--bg-surface)] px-2 py-2 text-sm";
export default function Performance({role}:{role:UserRole}){
 const [period,setPeriod]=useState("day"),[day,setDay]=useState(today),[employee,setEmployee]=useState(""),[refresh,setRefresh]=useState(0);
 const [detail,setDetail]=useState(""),[page,setPage]=useState(0),[summary,setSummary]=useState<Summary>(),[data,setData]=useState<Details>(),[error,setError]=useState("");
 const query="/api/v1/reports/activity?"+new URLSearchParams({period,day,employee});
 useEffect(()=>{const t=setInterval(()=>setRefresh(v=>v+1),120000);return ()=>clearInterval(t)},[]);
 useEffect(()=>{
  let active=true;setError("");
  if(day)apiFetch<Summary>(query).then(s=>{if(active)setSummary(s)}).catch(()=>{if(active){setSummary(undefined);setError("Unable to load activity. Refresh to retry.")}});
  return ()=>{active=false};
 },[query,refresh]);
 useEffect(()=>{
  let active=true;setData(undefined);
  if(detail)apiFetch<Details>(query+"&detail="+detail+"&page="+page).then(d=>{if(active)setData(d)}).catch(()=>{if(active)setError("Could not load details.")});
  return ()=>{active=false};
 },[query,detail,page,refresh]);
 const pct=summary?.total?Math.round(summary.connected*100/summary.total):0;
 const cards=summary?[
  ["assigned","Assignments",summary.assigned,"#2563eb"],["calls","Calls made",summary.total,"#6366f1"],
  ["connected","Connected",summary.connected,"#059669"],["missed","Not connected",summary.total-summary.connected,"#e27713"],
  ["admitted","Enrolled",summary.admitted,"#9333ea"],["sessions","Login / logout",summary.events,"#0284c7"]
 ] as const:[];
 const toggle=(key:string)=>{setPage(0);setDetail(detail===key?"":key)};
 return <section className="crm-card mb-5 space-y-3 p-3 sm:p-5">
 <div className="flex flex-wrap items-center gap-2">
 <h2 className="mr-auto text-base font-bold">{role==="TELECALLER"?"My performance":"Employee performance"}</h2>
 <div className="flex rounded-xl bg-slate-100 p-1">{["day","week","month"].map(p=><button key={p} aria-pressed={period===p} className={"rounded-lg px-3 py-1.5 text-xs font-semibold capitalize "+(period===p?"bg-blue-700 text-white shadow-sm":"text-slate-600")} onClick={()=>{setPeriod(p);setPage(0)}}>{p}</button>)}</div>
 <button aria-label="Refresh performance" className="p-2" onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={16}/></button></div>
 <div className="flex flex-wrap items-center gap-2">
 {role!=="TELECALLER"&&<select aria-label="Employee" className={control+" flex-1 basis-44"} value={employee} onChange={e=>{setEmployee(e.target.value);setPage(0)}}>
 <option value="">All visible employees</option>{summary?.staff.map(s=><option key={s.id} value={s.id}>{s.name} · {ROLE_LABELS[s.role]}{s.deletedAt?" (former)":""}</option>)}</select>}
 <input aria-label="Date in reporting period" className={control} type="date" max={today()} value={day} onChange={e=>{setDay(e.target.value||today());setPage(0)}}/>
 <span className="text-xs text-[var(--text-secondary)]">{period==="week"?"Mon–Sun · ":period==="month"?"Calendar month · ":""}IST</span></div>
 {error&&<p role="alert">{error}</p>}
 {summary&&<><div className="grid gap-3 md:grid-cols-[180px_1fr]">
 <button onClick={()=>toggle("calls")} aria-label="View all calls" className="flex items-center justify-center gap-4 rounded-xl bg-slate-50 p-3 text-slate-900 md:flex-col md:gap-2">
 <span style={{background:summary.total?`conic-gradient(#059669 0 ${pct}%, #e27713 ${pct}% 100%)`:"#cbd5e1"}} className="grid size-20 place-items-center rounded-full md:size-24"><strong className="grid size-16 place-items-center rounded-full bg-white text-xl md:size-20">{pct}%</strong></span>
 <span className="text-sm font-semibold">Connection rate<small className="block font-normal text-slate-600">{summary.minutes} min talk time</small></span></button>
 <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{cards.map(([key,title,count,color])=>
 <button key={key} aria-expanded={detail===key} onClick={()=>toggle(key)} style={{borderLeftColor:color}} className={"rounded-xl border border-l-4 p-2.5 text-left hover:shadow-sm "+(detail===key?"ring-2 ring-blue-500":"")}>
 <span className="flex items-center justify-between text-xs font-medium">{title}<ChevronRight size={14}/></span><strong className="text-xl tabular-nums">{count.toLocaleString("en-IN")}</strong></button>)}</div></div>
 <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><strong>{summary.students} unique students called</strong>
 <span className="text-[var(--text-secondary)]">Assignments include transfers</span></div>
 {period!=="day"&&summary.trend.length>0&&<div className="rounded-xl border p-3">
 <p className="mb-2 text-xs font-semibold">Calls by active day · Select a bar for records</p>
 <div className="flex gap-1 overflow-x-auto">{summary.trend.map(d=><button key={d.day} title={d.day+" · "+d.calls+" calls"} className="flex min-w-9 flex-1 flex-col items-center justify-end gap-1 text-xs" onClick={()=>{setPeriod("day");setDay(d.day);setPage(0);setDetail("calls")}}>
 <strong>{d.calls}</strong><span className="w-full max-w-12 rounded-t-md bg-indigo-500 hover:bg-indigo-700" style={{height:Math.max(4,Math.round(d.calls*64/Math.max(...summary.trend.map(x=>x.calls))))}}/><span>{d.day.slice(-2)}</span>
 </button>)}</div></div>}
 {role!=="TELECALLER"&&<button onClick={()=>toggle("reminders")} className={"w-full rounded-xl p-3 text-left text-sm font-medium "+(summary.reminders?"bg-amber-100 text-amber-950":"bg-slate-100 text-slate-700")}>{summary.reminders} incomplete invitations · 24h or older · current queue →</button>}</>}
 {detail&&<div className="rounded-xl border p-3 text-sm">
 <h3 className="font-bold">{detail==="reminders"?"Follow up now · expiry time":cards.find(c=>c[0]===detail)?.[1]}</h3>
 {detail==="sessions"&&<p className="text-xs">Explicit sign-ins and sign-outs only. Closing a browser may leave a session open.</p>}
 {!data&&!error&&"Loading…"}{data?.rows.length===0&&"No matching records."}
 {data?.rows.map((row,i)=><div key={i} className="mt-2 grid gap-1 border-t py-2 sm:grid-cols-[150px_1fr_2fr]"><time>{when.format(new Date(row.time))}</time><strong>{row.who}</strong>{row.href?<Link className="text-blue-600 underline" href={row.href}>{row.text}</Link>:<span>{row.text}</span>}</div>)}
 <div className="flex justify-between">{page>0&&<button onClick={()=>setPage(page-1)}>Previous</button>}{data?.more&&<button onClick={()=>setPage(page+1)}>Next 25 →</button>}<button onClick={()=>toggle(detail)}>Close</button></div></div>}
 </section>
}
