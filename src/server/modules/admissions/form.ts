import {z} from "zod";
import {admissionCourses} from "@/lib/admission";
import {normalizeIndianPhone} from "@/lib/phone";
import type {Prisma} from "@prisma/client";
const name=z.string().trim().min(1).max(160);
const optional=(max:number)=>z.string().trim().max(max).optional().transform(v=>v||null);
export const formSchema=z.object({
  leadId:z.string().uuid(), studentName:name,guardianName:name,
  guardianPhoneE164:z.string().transform(n=>normalizeIndianPhone(n).e164).pipe(z.string().min(1)),
  course:z.enum(admissionCourses), coachingType:z.enum(["FREE","PAID"]),
  district:name.max(100),mandal:optional(100),villageTown:optional(120),
  schoolCollege:optional(160),preferredCollege:optional(160),educationLevel:optional(80),
  entranceExamScore:optional(80),entranceExamRank:z.coerce.number().int().positive().max(2147483647).nullable(),
  batchPreference:optional(100),committedFeeInr:z.coerce.number().int().min(0).max(2000000),
}).refine(v=>v.coachingType==="FREE"?v.committedFeeInr===0:v.committedFeeInr>0,
  {message:"Use zero tuition for free coaching and a positive commitment for paid coaching."});
export const readyWhere:Prisma.LeadWhereInput={
  stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]}, isDnc:false,admissions:{none:{}},
  OR:[{stage:"COUNSELLING_BOOKED"},{latestInterest:{in:["INTERESTED","HIGHLY_INTERESTED","WANTS_COUNSELLING"]}}],
};
