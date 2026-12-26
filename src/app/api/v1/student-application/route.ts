import {createHash,randomBytes} from "node:crypto";
import {prisma} from "@/lib/prisma";
import {z} from "zod";
import {normalizeIndianPhone} from "@/lib/phone";
import {admissionCourses} from "@/lib/admission";
import {writeAuditLog} from "@/server/modules/audit";

const text=z.string().trim().min(1).max(150);
const phone=z.string().max(25).transform(n=>normalizeIndianPhone(n).e164).pipe(z.string());
const schema=z.object({studentName:text,guardianName:text,guardianPhoneE164:phone,email:z.string().email().max(180),
 address:text.max(400),district:text.max(90),schoolCollege:text,preferredCollege:z.string().max(150),educationLevel:text.max(80),
 idLastFour:z.string().regex(/^(?:[0-9]{4})?$/),course:z.enum(admissionCourses),consent:z.literal("on"),
 utr:z.string().trim().regex(/^(?:[0-9]{12})?$/)});
export async function POST(req:Request){
 const fail=(message="Invalid, used or expired invitation. Contact your caller.")=>Response.json({message},{status:400});
 if(Number(req.headers.get("content-length"))>12000)return fail();
 const raw=await req.json().catch(()=>null);
 const check=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),mobile:phone}).safeParse(raw);
 if(!check.success)return fail("Check your invitation and registered mobile.");
 const digest=createHash("sha256").update(check.data.token).digest("hex");
 const invite=await prisma.studentInvite.findUnique({where:{digest}});
 if(!invite || invite.used || invite.expires<=new Date())return fail();
 const {leadId,ownerId}=invite;
 const bank=process.env.CRM_BANK_DETAILS||"";
 const qr=process.env.CRM_PAYMENT_QR?.match(/^\/[a-zA-Z0-9_-]+\.(png|jpg|webp)$/)?.[0]||"";
 const parsed=schema.safeParse(raw);
 return prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM leads WHERE id=${leadId}::uuid FOR UPDATE`;
  const lead=await tx.lead.findFirst({where:{id:leadId,primaryPhoneE164:check.data.mobile,assignedAgentId:ownerId,
    assignedAgent:{isActive:true},stage:{notIn:["CLOSED_NOT_CONVERTED","ADMITTED"]},isDnc:false,admissionFormSubmittedAt:null,
    admissions:{none:{}},registrationPayments:{none:{status:{not:"REJECTED"}}}}});
  if(!lead)return fail();
  if(raw.preview===true)return Response.json({bank,qr});
  if(!parsed.success)return fail("Check "+parsed.error.issues[0].path[0]+" and try again.");
  const {course,utr,idLastFour,address,consent,...data}=parsed.data;
  const selected=await tx.course.findFirst({where:{code:course,isActive:true}});
  if(!selected)return fail("Course unavailable. Please contact the institute.");
  if(utr){
    if(!bank&&!qr)return fail();
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${utr}))`;
    if(await tx.registrationPayment.count({where:{utrReference:utr,status:{not:"REJECTED"}}}))return fail("Reference already submitted. Contact the institute.");
  }
  const used=await tx.studentInvite.updateMany({where:{digest,used:false,expires:{gt:new Date()}},data:{used:true,address,idLastFour:idLastFour||null}});
  if(!used.count)return fail();
  const applicationNo=lead.applicationNo??`RS-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  await tx.lead.update({where:{id:leadId},data:{...data,applicationNo,courseId:selected.id,allowEmail:!!consent,allowWhatsapp:true,
    admissionFormSubmittedAt:new Date(),admissionFormSubmittedById:ownerId,stage:"COUNSELLING_BOOKED"}});
  if(utr)await tx.registrationPayment.create({data:{leadId,uploadedById:ownerId,utrReference:utr,paymentMethod:"Student UPI",amountInr:2500,status:"PENDING_TL"}});
  await writeAuditLog({actorId:null,leadId,entityId:leadId,entityType:"Lead",action:"STUDENT_SELF_SUBMISSION",summary:applicationNo+(utr?" · payment reference pending verification":" · form only")},tx);
  return Response.json({applicationNo});
 });
}
