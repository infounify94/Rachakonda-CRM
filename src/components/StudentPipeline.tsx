"use client";
import {Reclaim} from "@/components/Reclaim";

import Link from "next/link";
import {useEffect,useState} from "react";
import {apiFetch} from "@/lib/client-api";

interface Pipeline {
  total:number;
  reserve:number;
  assigned:number;
  requests:number;
  at:string;
  rows:{id:string; name:string; isActive:boolean;role:string; counts:Record<string,number>}[];
}
const columns=[
  ["assigned","Assigned"],["attempted","Attempted"],["remaining","Untouched"],
  ["responded","Connected"],["unanswered","No answer"],["interested","Interested"],
  ["declined","Not interested"],["callbacks","Callbacks"],["admitted","Admitted"],
];
const number=(value:number)=>value.toLocaleString("en-IN");

export function StudentPipeline({refresh}:{refresh:object}){
  const [revision,bump]=useState(0);
  const [data,setData]=useState<Pipeline>();
  const [failed,setFailed]=useState(false);
  const [filter,setFilter]=useState("");
  useEffect(()=>{
    let cancelled=false;
    apiFetch<Pipeline>("/api/v1/reports/pipeline").then(result=>{
      if(!cancelled){setData(result);setFailed(false)}
    }).catch(()=>{if(!cancelled)setFailed(true)});
    return ()=>{cancelled=true};
  },[refresh,revision]);
  if(!data) return <div role="status" className="crm-card p-4 text-sm">{failed?"Student totals unavailable. Refresh to retry.":"Counting students…"}</div>;
  const totals=[
    ["Total students",data.total,"/leads"],
    ["Ready in reserve",data.reserve,"/leads?pipeline=reserve"],
    ["Assigned",data.assigned,"/leads?pipeline=assigned"],
    ["Batch requests",data.requests,"/assignments"],
  ] as const;
  const rows=data.rows.filter(r=>r.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="crm-card min-w-0 overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
      <h2 className="font-semibold">Student progress by caller</h2>
      <span className="text-xs text-[var(--text-muted)]">{failed?"Refresh failed · showing last totals":"Updates every 30s"} · {new Date(data.at).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"})} IST</span>
    </div>
    <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4">
      {totals.map(([label,count,href])=><Link key={label} href={href} className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3 hover:ring-1 hover:ring-blue-500">
        <div className="text-xs text-[var(--text-secondary)]">{label} ↗</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{number(count)}</div>
      </Link>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-3">
      <p className="max-w-xl text-xs leading-5 text-[var(--text-secondary)]">All dates · Current owner · Each student counts once per column. Attempted means at least one saved result. Connected and no answer reflect the latest result. Select a count to see students.</p>
      <input aria-label="Search caller" placeholder="Search caller" value={filter} onChange={e=>setFilter(e.target.value)} className="w-full rounded-lg border border-[var(--border-default)] px-3 py-2 text-sm sm:w-44"/>
    </div>
    <div className="max-h-80 overflow-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead className="sticky top-0 z-10 bg-[var(--bg-subtle)] text-xs"><tr>
          <th className="sticky left-0 bg-[var(--bg-subtle)] px-4 py-3 text-left">Caller</th>
          {columns.map(([key,title])=><th key={key} className="px-3 font-medium">{title}</th>)}
        </tr></thead>
        <tbody>{rows.map(row=><tr key={row.id} className="border-t border-[var(--border-default)]">
          <th className="sticky left-0 bg-[var(--bg-surface)] px-4 py-3 text-left font-medium"><Link href={`/calls?agentId=${row.id}`}>{row.name}{row.isActive?"":" (inactive)"}</Link>{row.role==="TELECALLER" && <Reclaim id={row.id} name={row.name} done={()=>bump(n=>n+1)}/>}</th>
          {columns.map(([key,label])=><td key={key}><Link aria-label={row.name+" "+label+" "+row.counts[key]} href={`/leads?assignedAgentId=${row.id}&pipeline=${key}`} className="block px-3 py-3 text-blue-600 hover:underline dark:text-blue-400">{number(row.counts[key])}</Link></td>)}
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-4 text-sm">No matching callers.</p>}
    </div>
  </section>;
}
