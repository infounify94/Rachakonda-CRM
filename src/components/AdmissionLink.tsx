import Link from "next/link";
import {readyForForm} from "@/lib/admission";
export function AdmissionLink({lead}:{lead:{id:string;stage:string;latestInterest?:string|null}}){
  return readyForForm(lead)?<Link className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white" href={`/admissions/new?leadId=${lead.id}`}>Open Admission Form</Link>:null;
}
