import {prisma} from "@/lib/prisma";
import {sendEmailViaAvailableProvider} from "@/server/modules/notifications";
import {writeAuditLog} from "@/server/modules/audit";

export async function deliverReceipt(id:string){
 const p=await prisma.registrationPayment.findUniqueOrThrow({where:{id},include:{lead:{include:{course:true,admissions:{take:1}}},adminReviewedBy:true}});
 const l=p.lead;
 if(p.status!=="ADMIN_APPROVED"||l.isDnc)return;
 const company=process.env.CRM_COMPANY_DETAILS||"Rachakonda Solutions";
 const number="RS-"+p.id.toUpperCase();
 const text=[company,"Registration payment receipt "+number,
   "Date "+p.adminReviewedAt?.toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}),
   "Student "+l.studentName,"Application "+l.applicationNo,"Enrolment "+l.admissions[0]?.studentIdCode,
   "Course "+(l.course?.code||"Registration"),"Received INR "+p.amountInr+" via "+p.paymentMethod,
   "Approved by "+p.adminReviewedBy?.name,"Your admission is confirmed."].join("\n");
 const html="<pre style='white-space:pre-wrap'>"+text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")+"</pre>";
 const endpoint=process.env.CRM_WHATSAPP_WEBHOOK,key=process.env.CRM_WHATSAPP_SECRET;
 async function dispatch(channel:string,send?:()=>Promise<boolean>){
   const status=!send?"SKIPPED":await send().catch(()=>false)?"ACCEPTED":"FAILED";
   await writeAuditLog({actorId:p.adminReviewedById,leadId:l.id,entityType:"RegistrationPayment",entityId:id,
     action:"RECEIPT_"+channel+"_"+status,summary:channel+" receipt "+status});
 }
 await Promise.all([
   dispatch("EMAIL",l.allowEmail&&l.email?async()=> (await sendEmailViaAvailableProvider({to:l.email!,subject:"Admission confirmed · "+number,html,text})).success:undefined),
   dispatch("WHATSAPP",l.allowWhatsapp&&endpoint?.startsWith("https://")&&key?async()=> (await fetch(endpoint,{method:"POST",redirect:"error",
     headers:{"content-type":"application/json",Authorization:"Bearer "+key,"Idempotency-Key":id},
     body:JSON.stringify({to:l.primaryPhoneE164,text,receiptNumber:number}),signal:AbortSignal.timeout(10000)})).ok:undefined)
 ]);
}
