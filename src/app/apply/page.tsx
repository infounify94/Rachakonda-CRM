"use client";
import {useState} from "react";
import {admissionCourses} from "@/lib/admission";
const fields=[
 ["studentName","Student name"],["guardianName","Father / guardian name"],["guardianPhoneE164","Guardian mobile","tel"],
 ["email","Email for receipt","email"],["address","Full address"],["district","District"],["schoolCollege","School / college"],
 ["educationLevel","Qualification"],["preferredCollege","Preferred college (optional)"],["aadhaar","Aadhaar number (optional) · Enter 12 digits. Only the last four are sent and saved."]
];
export default function Apply(){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState("");
 const [pay,setPay]=useState<{bank:string;qr:string}|null>(null);
 const input="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base";
 return <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900">
 <section className="mx-auto max-w-xl rounded-2xl bg-white p-5 shadow-sm">
 <p className="font-semibold text-blue-700">Rachakonda Solutions</p><h1 className="mb-5 text-2xl font-bold">Student admission</h1>
 {done?<div role="status">Application <strong>{done}</strong> received. Admission is pending review. If you paid without entering a reference, send your receipt to your caller. Do not pay twice.</div>:
 <form className="space-y-4 text-sm font-medium" onSubmit={async e=>{
  e.preventDefault();setBusy(true);setError("");
  const data=Object.fromEntries(new FormData(e.currentTarget));
   if(pay){data.idLastFour=String(data.aadhaar||"").slice(-4);delete data.aadhaar;}
  try{
   const res=await fetch("/api/v1/student-application",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...data,preview:!pay,token:location.hash.slice(1)})});
   const result=await res.json();
   if(!res.ok)setError(result.message||"Check your invitation.");else if(pay)setDone(result.applicationNo);else setPay(result);
  }catch{setError("Could not confirm submission. Check with your caller before paying again.")}finally{setBusy(false)}
 }}>
 <label className="block">Registered mobile<input className={input} name="mobile" required readOnly={!!pay} type="tel"/></label>
 {pay&&<>
 {fields.map(([name,label,type])=><label key={name} className="block">{label}<input name={name} className={input} type={type||"text"} required={!label.includes("optional")} maxLength={name==="aadhaar"?12:150} {...(name==="aadhaar"?{inputMode:"numeric",autoComplete:"off",pattern:"[2-9][0-9]{11}",title:"Enter the 12 digits without spaces"}:{})}/></label>)}
 <label className="block">Applying for<select className={input} name="course" required defaultValue=""><option value="">Select course</option>{admissionCourses.map(c=><option key={c}>{c}</option>)}</select></label>
 <div className="space-y-3 rounded-xl bg-slate-100 p-4"><h2 className="font-bold">Registration fee · ₹2,500</h2>
 {pay.bank||pay.qr?<><p className="whitespace-pre-line">{pay.bank}</p>{pay.qr&&<img src={pay.qr} alt="Institute payment QR" className="mx-auto w-56"/>}
 <label className="block">Already paid? Enter 12-digit UPI reference<input name="utr" pattern="[0-9]{12}" inputMode="numeric" className={input}/></label></>:<><input type="hidden" name="utr"/><p>Payment instructions are unavailable. Submit your form and contact the institute.</p></>}</div>
 <label className="block"><input type="checkbox" name="consent" required/> I am the adult applicant or guardian and agree to admission processing and receipt delivery by email and WhatsApp.</label>
 </>}
 {error&&<p role="alert" className="text-red-700">{error}</p>}
 <button disabled={busy} className="w-full rounded-xl bg-blue-700 p-3 text-white disabled:opacity-50">{busy?"Checking…":pay?"Submit application":"Continue"}</button>
 </form>}</section></main>
}
