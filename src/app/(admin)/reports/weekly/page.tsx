"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { istWeek, type WeeklyData, type WeeklyRow } from "@/lib/week";

const label = (day:string) => new Date(day+"T12:00:00Z").toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"});
const columns: [string,(r:WeeklyRow)=>string|number][] = [
  ["Calls",r=>r.calls],["Connected",r=>r.connected],["Connect %",r=>r.rate+"%"],
  ["Talk time",r=>Math.floor(r.seconds/3600)+"h "+Math.floor(r.seconds%3600/60)+"m"],
  ["Avg. talk",r=>r.average+"s"],["Students reached",r=>r.students],["Pending now",r=>r.pending],
  ["Interested",r=>r.interested],["Parent call",r=>r.parents],["Visits booked",r=>r.booked],
  ["Attended",r=>r.attended],["Enrolled",r=>r.admissions],["Conversion",r=>r.connected?r.conversion+"%":"—"],
  ["Revenue",r=>"₹"+r.revenue.toLocaleString("en-IN")],["Target days",r=>r.target?r.met+"/7":"—"],["EODs",r=>r.eod],
];
export default function Weekly(){
  const [week,setWeek]=useState("0"),[team,setTeam]=useState(""),[role,setRole]=useState(""),[sort,setSort]=useState("admissions");
  const [data,setData]=useState<WeeklyData>(),[error,setError]=useState("");
  const query = new URLSearchParams({week,sort,...(team?{team}:{}),...(role?{role}:{})});
  const url="/api/v1/reports/weekly?"+query;
  useEffect(()=>{
    let current=true;
    setError("");
    apiFetch<WeeklyData>(url).then(r=>{if(current)setData(r)}).catch(e=>{if(current)setError(e.message)});
    return ()=>{current=false};
  },[url]);
  const top=Math.max(0,...(data?.rows.map(r=>r.admissions)??[]));
  function employee(r:WeeklyRow){
    return <div className="min-w-36 break-words text-left"><strong>{r.name}</strong>
      <div className="mt-1 text-xs font-normal text-[var(--text-secondary)]">{r.role==="COUNSELLOR"?"Department Incharge":r.role==="SUPERVISOR"?"Team Lead":"Telecaller"} · {r.target} calls/day</div>
      {top && r.admissions===top ? <span className="text-xs text-emerald-700 dark:text-emerald-300">Most enrolments</span> :
       !r.calls && !r.name.endsWith("(inactive)") ? <span className="text-xs text-[var(--text-secondary)]">No logged calls</span> : null}</div>;
  }
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-bold">Weekly performance</h1>
        <p className="text-sm text-[var(--text-secondary)]">Monday to Sunday · India time</p></div>
      {data?.canExport&&<a href={url+"&format=csv"} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white"><Download size={16}/>Export CSV</a>}
    </header>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 [&_select]:h-11 [&_select]:min-w-0 [&_select]:rounded-xl [&_select]:border [&_select]:px-2 [&_select]:text-sm">
      <select aria-label="Week" value={week} onChange={e=>setWeek(e.target.value)}>
        {Array.from({length:53},(_,i)=>{const days=istWeek(i).days;return <option key={i} value={i}>{i===0?"This week":i===1?"Last week":label(days[0])+" "+days[0].slice(0,4)}</option>})}
      </select>
      <select aria-label="Team" value={team} onChange={e=>setTeam(e.target.value)}><option value="">All teams</option>{data?.teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <select aria-label="Role" value={role} onChange={e=>setRole(e.target.value)}><option value="">All calling roles</option><option value="SUPERVISOR">Team Lead</option><option value="TELECALLER">Telecaller</option><option value="COUNSELLOR">Department Incharge</option></select>
      <select aria-label="Sort by" value={sort} onChange={e=>setSort(e.target.value)}><option value="admissions">Enrolments</option><option value="calls">Calls</option><option value="connected">Connected</option><option value="revenue">Revenue</option></select>
    </div>
    {error?<p role="alert">{error}</p>:!data?<p>Loading performance…</p>:<>
      <section className="crm-card p-3 sm:p-5">
        <h2 className="mb-3 font-semibold">{label(data.days[0].date)} – {label(data.days[6].date)} · {data.rows.length} staff</h2>
        <table className="w-full text-right text-[11px] tabular-nums sm:text-sm">
          <thead><tr><th className="text-left">Day</th><th>Calls</th><th>Connected</th><th>Interested</th><th>Enrolled</th></tr></thead>
          <tbody>{data.days.map((d,i)=><tr key={d.date} className="border-t border-[var(--border-default)]"><th className="py-2 text-left">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][i]}</th><td>{d.calls}</td><td>{d.connected}</td><td>{d.interested}</td><td>{d.admissions}</td></tr>)}</tbody>
        </table>
      </section>
      {!data.rows.length?<p>No employees match these filters.</p>:<>
      <div className="crm-card hidden overflow-auto md:block">
        <table className="w-full whitespace-nowrap text-right text-xs tabular-nums [&_td]:p-3 [&_th]:p-3">
          <thead><tr><th className="text-left">Employee</th>{columns.map(([key])=><th key={key}>{key}</th>)}</tr></thead>
          <tbody>{data.rows.map(r=><tr className="border-t border-[var(--border-default)]" key={r.id}><th className="sticky left-0 bg-[var(--bg-surface)]">{employee(r)}</th>{columns.map(([key,get])=><td key={key}>{get(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="space-y-3 md:hidden">{data.rows.map(r=><details key={r.id} className="crm-card p-4"><summary className="cursor-pointer">{employee(r)}
        <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold"><span>{r.calls} calls</span><span>{r.admissions} enrolled</span><span>₹{r.revenue.toLocaleString("en-IN")}</span></div></summary>
        <dl className="mt-3 grid grid-cols-2 gap-3">{columns.map(([key,get])=><div key={key}><dt className="text-xs text-[var(--text-secondary)]">{key}</dt><dd className="font-semibold">{get(r)}</dd></div>)}</dl>
      </details>)}</div></>}
      <p className="text-xs leading-5 text-[var(--text-secondary)]">Pending work, team and targets reflect current assignments. Average talk time uses connected calls. Conversion divides credited enrolments by connected calls. Revenue uses the approval date. Interested and parent call count logged outcomes.</p>
    </>}
  </div>
}
