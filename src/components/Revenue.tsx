"use client";
import {useEffect,useState} from "react";
import type {revenueReport} from "@/server/modules/admissions/revenue";
import {apiFetch} from "@/lib/client-api";

type Report=Awaited<ReturnType<typeof revenueReport>>;
const rupees=(v:number)=>"₹"+v.toLocaleString("en-IN");
function Table({title,headers,rows}:{title:string;headers:string[];rows:(string|number)[][]}){
  return <div className="mt-5">
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    <div className="max-h-72 overflow-auto"><table className="w-full whitespace-nowrap text-right text-xs">
      <thead className="sticky top-0 bg-[var(--bg-subtle)]"><tr>{headers.map(h=><th className="p-3 first:text-left" key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((row,i)=><tr className="border-t border-[var(--border-default)]" key={i}>{row.map((v,j)=><td key={j} className="p-3 tabular-nums first:text-left first:font-semibold">{v}</td>)}</tr>)}</tbody>
    </table></div>
  </div>;
}
export function Revenue({refresh}:{refresh:object}){
  const [report,setReport]=useState<Report>();
  const [error,setError]=useState("");
  useEffect(()=>{
    let live=true;
    apiFetch<Report>("/api/v1/reports/revenue").then(r=>{if(live){setReport(r);setError("")}}).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false};
  },[refresh]);
  if(error)return <p role="alert">{error}</p>;
  if(!report)return <p>Loading approved revenue…</p>;
  return <section className="crm-card min-w-0 p-5">
    <h2 className="font-semibold">Company revenue · All time</h2>
    <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[["Approved paid",rupees(report.approved)],["Pending verification",rupees(report.pending)],["Enrolled students",report.enrolled],["Average per caller",rupees(report.average)]].map(([label,value])=>
        <div key={label} className="rounded-xl bg-[var(--bg-subtle)] p-3"><p className="text-xs">{label}</p><b className="text-xl">{value}</b></div>)}
    </div>
    <p className="mt-3 text-xs text-[var(--text-secondary)]">Only approved receipts count as revenue. {rupees(report.unattributed)} remains unattributed. Average uses credited revenue across all listed callers.</p>
    <Table title="Revenue and conversions by telecaller" headers={["Caller","Calls made","Unique students","Connected","Follow-ups done","Visits attended","Enrolled","Revenue","Est. incentive"]}
      rows={report.callers.map(r=>[r.name,r.calls,r.students,r.connected,r.followups,r.visits,r.enrolled,rupees(r.revenue),rupees(r.incentive)])}/>
    <Table title="Revenue and conversions by team lead" headers={["Team lead","Callers","Calls","Enrolled","Team revenue"]}
      rows={report.leaders.map(r=>[r.name,r.callers,r.calls,r.enrolled,rupees(r.revenue)])}/>
    <p className="mt-2 text-xs">Calls follow current reporting lines. Conversions use the team recorded at enrolment or credit correction.</p>
  </section>;
}
