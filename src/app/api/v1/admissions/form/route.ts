import {after} from "next/server";
import {randomBytes} from "node:crypto";
import {prisma} from "@/lib/prisma";
import {buildLeadScopeWhere,requireApiAuth} from "@/server/auth/rbac";
import {writeAuditLog} from "@/server/modules/audit";
import {formSchema,readyWhere} from "@/server/modules/admissions/form";
import {sendAdmissionApplicationEmail} from "@/server/modules/notifications";

export async function POST(request:Request){
  const auth=await requireApiAuth(request,{permission:"followups:manage"});
  if("errorResponse" in auth)return auth.errorResponse;
  const parsed=formSchema.safeParse(await request.json().catch(()=>null));
  if(!parsed.success){
    const issue=parsed.error.issues[0];
    return Response.json({message:issue.path[0]==="guardianPhoneE164"?"Enter a valid Indian guardian phone number.":issue.message},{status:400});
  }
  const {leadId,course,...fields}=parsed.data;
  const selected=await prisma.course.findFirst({where:{code:course,isActive:true}});
  if(!selected)return Response.json({message:"Course unavailable."},{status:400});
  const saved = await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM leads WHERE id=${leadId}::uuid FOR UPDATE`;
    const lead=await tx.lead.findFirst({where:{id:leadId,AND:[readyWhere,buildLeadScopeWhere(auth.actor)]}});
    if(!lead)return {error: Response.json({message:"Student unavailable or not eligible."},{status:409})};
    const applicationNo=lead.applicationNo??`RS-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    await tx.lead.update({where:{id:leadId},data:{...fields,applicationNo,courseId:selected.id,
      admissionFormSubmittedAt:lead.admissionFormSubmittedAt??new Date(),
      admissionFormSubmittedById:lead.admissionFormSubmittedById??auth.actor.id,stage:"COUNSELLING_BOOKED"}});
    await writeAuditLog({actorId:auth.actor.id,leadId,entityType:"Lead",entityId:leadId,action:"ADMISSION_FORM_SUBMITTED",
      summary:`Application ${applicationNo} · ${course} · ₹${fields.committedFeeInr} committed`},tx);
    return {applicationNo, email: lead.allowEmail && !lead.isDnc && !lead.admissionFormSubmittedAt ? lead.email?.trim() : null};
  });
  if("error" in saved) return saved.error;

  const recipient = saved.email;
  const emailQueued = Boolean(recipient?.includes("@"));
  if (recipient && emailQueued) {
    after(async () => {
      try {
        const result = await sendAdmissionApplicationEmail({
          to: recipient, studentName: fields.studentName, applicationNo: saved.applicationNo,
          course, coachingType: fields.coachingType, committedFeeInr: fields.committedFeeInr,
        });
        await writeAuditLog({
          actorId:auth.actor.id,leadId,entityType:"Lead",entityId:leadId,
          action:result.success ? "EMAIL_SENT" : "EMAIL_FAILED",
          summary:result.success ? "Application email accepted by provider" : "Application email failed",
          metadata:{recipient,provider:result.provider ?? "none",status:result.status ?? "invalid"},
        });
      } catch {
        console.warn("Unable to complete application email audit");
      }
    });
  }
  return Response.json({applicationNo: saved.applicationNo, emailQueued});
}
