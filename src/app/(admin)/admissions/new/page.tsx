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
  const waDigits = String(lead.primaryPhoneE164 || lead.guardianPhoneE164 || "").replace(/\D/g, "");
  const waMessage = encodeURIComponent(
    `Hello ${lead.studentName},\n\nYour application *${application}* with Rachakonda Solutions has been received!\nPlease pay the ₹2,500 registration fee using the QR code / UPI details we share and reply with your payment screenshot & UTR number.\n\nHelpdesk: +91 9640333313`
  );
  if(application)return (
    <section className="crm-card mx-auto max-w-xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">Application submitted · {application}</h1>
      <p className="text-sm text-slate-600">{lead.studentName} is awaiting enrolment. A confirmation email has been queued if an email is on file. Team verification and admin approval are required for the receipt.</p>
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-600">
        <strong className="block text-slate-800 mb-1">Payment QR Code (Coming Soon)</strong>
        Once you provide your UPI ID / QR screenshot, it will display right here for instant student payment &amp; screenshot sharing.
      </div>
      <div className="flex flex-wrap gap-2">
        {payment}
        {waDigits.length >= 10 && (
          <a
            href={`https://wa.me/${waDigits.startsWith("91") ? waDigits : "91" + waDigits.slice(-10)}?text=${waMessage}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Send on WhatsApp
          </a>
        )}
        <Link href="/dialer" className="inline-block rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          Back to Call List
        </Link>
      </div>
    </section>
  );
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
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <Link href={`/leads/${lead.id}`} className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline">
          ← Back to student profile
        </Link>
        <h1 className="text-xl font-bold">Admission form · {lead.studentName}</h1>
        <p className="mt-0.5 text-xs text-slate-600">
          Student not ready right now? You can leave this page safely — they remain saved under <strong>My leads → Ready for Form</strong>.
        </p>
      </div>
      <Link
        href="/leads?pipeline=ready"
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        Fill Later (My Ready Leads)
      </Link>
    </div>
    {lead.admissionFormSubmittedAt && <div>Application {lead.applicationNo} {payment}</div>}
    <div className="grid gap-4 text-sm sm:grid-cols-2">{fields.map(([key,label],i)=>
      <label key={key}>{label}{i<4?" *":""}<input required={i<4} className={input} name={key} defaultValue={lead[key]??""} type={key==="guardianPhoneE164"?"tel":key==="entranceExamRank"?"number":"text"} min={1}/></label>)}
      <label>Course *<select required name="course" className={input} defaultValue={lead.course?.code||""}><option value="">Choose course</option>{admissionCourses.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Coaching<select name="coachingType" className={input} value={paid?"PAID":"FREE"} onChange={e=>setPaid(e.target.value==="PAID")}><option value="FREE">Free</option><option value="PAID">Paid</option></select></label>
      <label>Total committed tuition (₹)<input key={String(paid)} type="number" min={paid?1:0} max={2000000} required readOnly={!paid} name="committedFeeInr" defaultValue={paid?lead.committedFeeInr||"":0} className={input}/></label>
    </div>
    <p className="text-sm">Submitting creates an application. The ₹2,500 registration receipt is verified separately.</p>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={busy} className="rounded-lg bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
        {busy ? "Saving…" : "Submit admission form"}
      </button>
      <Link
        href={`/leads/${lead.id}`}
        className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        Save Later / Back
      </Link>
    </div>
  </form>;
}
