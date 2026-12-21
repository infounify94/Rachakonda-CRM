"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {apiFetch} from "@/lib/client-api";
import {admissionCourses,readyForForm} from "@/lib/admission";

const fields=[
  ["studentName","Student name"],["guardianName","Parent or guardian"],["guardianPhoneE164","Guardian mobile"],
  ["district","District"],["mandal","Mandal"],["villageTown","Village or town"],["schoolCollege","School or college"],
  ["preferredCollege","Preferred college"],["educationLevel","Qualification"],["entranceExamScore","Exam score"],
  ["entranceExamRank","Exam rank"],["batchPreference","Batch preference"]
];
type Student=Record<string,string>&{course?:{code:string};stage:string;id:string};
const input="mt-1 block h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm";
export default function AdmissionForm(){
  const [lead,setLead]=useState<Student>();
  const [paid,setPaid]=useState(false);
  const [application,setApplication]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const id=new URLSearchParams(location.search).get("leadId");
    if(!id){setError("Choose an interested student first.");return}
    apiFetch<{lead:Student}>("/api/v1/leads/"+encodeURIComponent(id)).then(({lead:l})=>{
      if(!readyForForm(l)||l.isDnc) return setError("Student unavailable for a new application.");
      setLead(l);setPaid(l.coachingType==="PAID");
    }).catch(e=>setError(e.message));
  },[]);
  if(!lead)return <p>{error||"Loading student…"} <Link href="/leads?pipeline=ready" className="underline">Ready students</Link></p>;
  const payment=<Link className="inline-block rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white" href={`/payments?leadId=${lead.id}`}>Upload ₹2,500 Fee Receipt</Link>;
  if(application)return <section className="crm-card mx-auto max-w-xl space-y-4 p-6"><h1 className="text-xl font-semibold">Application submitted · {application}</h1><p>{lead.studentName} is awaiting enrolment. Team verification and admin approval are required for the receipt.</p>{payment}</section>;
  return <form className="crm-card mx-auto max-w-3xl space-y-5 p-5" onSubmit={async e=>{
    e.preventDefault();if(busy)return;
    const values=Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);setError("");
    try{
      const res=await apiFetch<{applicationNo:string}>("/api/v1/admissions/form",{method:"POST",body:JSON.stringify({...values,
        leadId:lead.id,entranceExamRank:values.entranceExamRank||null,committedFeeInr:paid?values.committedFeeInr:0})});
      setApplication(res.applicationNo);window.scrollTo(0,0);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }}>
    <h1 className="text-xl font-bold">Admission form · {lead.leadCode}</h1>
    {lead.admissionFormSubmittedAt && <div>Application {lead.applicationNo} {payment}</div>}
    <div className="grid gap-4 text-sm sm:grid-cols-2">{fields.map(([key,label],i)=>
      <label key={key}>{label}{i<4?" *":""}<input required={i<4} className={input} name={key} defaultValue={lead[key]??""} type={key==="guardianPhoneE164"?"tel":key==="entranceExamRank"?"number":"text"} min={1}/></label>)}
      <label>Course *<select required name="course" className={input} defaultValue={lead.course?.code||""}><option value="">Choose course</option>{admissionCourses.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Coaching<select name="coachingType" className={input} value={paid?"PAID":"FREE"} onChange={e=>setPaid(e.target.value==="PAID")}><option value="FREE">Free</option><option value="PAID">Paid</option></select></label>
      <label>Total committed tuition (₹)<input key={String(paid)} type="number" min={paid?1:0} max={2000000} required readOnly={!paid} name="committedFeeInr" defaultValue={paid?lead.committedFeeInr||"":0} className={input}/></label>
    </div>
    <p className="text-sm">Submitting creates an application. The ₹2,500 registration receipt is verified separately.</p>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    <button disabled={busy} className="rounded-lg bg-blue-700 px-5 py-3 text-white">{busy?"Saving…":"Submit admission form"}</button>
  </form>;
}
