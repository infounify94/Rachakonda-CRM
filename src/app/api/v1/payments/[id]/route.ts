import {after} from "next/server";
import {deliverReceipt} from "@/server/modules/admissions/receipt";
import {receiptScope} from "@/server/auth/rbac";
import {conversionCredit,canApprove} from "@/server/modules/admissions/credit";
import { connectedCall } from "@/server/modules/admissions/progress";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

const reviewSchema = z.object({
  action: z.enum(["TL_VERIFY", "ADMIN_APPROVE", "REJECT"]),
  note: z.string().max(255).optional(),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid payment identifier" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid review action" }, { status: 400 });
  }

  const scopeWhere = receiptScope(auth.actor);
  const payment = await prisma.registrationPayment.findFirst({
    where: { id, lead: scopeWhere },
    include: {
      lead: {
        select: {
          id: true,
          leadCode: true,
          courseId: true,
          academicCycle: true,
          coachingType: true,
          applicationNo: true,
          admissions: { take: 1 },
        },
      },
    },
  });
  if (!payment) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Payment record not found or access denied" }, { status: 404 });
  }

  if(!["PENDING_TL","TL_VERIFIED"].includes(payment.status))
    return NextResponse.json({message:"This payment is already final."},{status:409});
  const now = new Date();
  const isAdmin = ["SUPER_ADMIN","AUDITOR"].includes(auth.actor.role);
  const precheck = auth.actor.role==="SUPERVISOR" || isAdminRole(auth.actor.role);
  if((!precheck && !isAdmin) || (parsed.data.action==="TL_VERIFY" && !precheck))
    return NextResponse.json({message:"Reviewer access required"},{status:403});
  if(parsed.data.action==="ADMIN_APPROVE" && [payment.tlReviewedById,payment.uploadedById].includes(auth.actor.id))
    return NextResponse.json({message:"A different reviewer must approve this payment."},{status:409});

  if (parsed.data.action === "ADMIN_APPROVE" && !isAdmin) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only Auditor or Super Admin can give final ₹2,500 approval" },
      { status: 403 },
    );
  }

  try {
  if (parsed.data.action === "TL_VERIFY") {
    if (payment.status !== "PENDING_TL") {
      return NextResponse.json({ error: "CONFLICT", message: "Receipt is no longer pending TL pre-check" }, { status: 409 });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.registrationPayment.update({
        where: { id: payment.id,status:payment.status },
        data: {
          status: "TL_VERIFIED",
          tlReviewedById: auth.actor.id,
          tlNote: parsed.data.note?.trim() || "Pre-checked by Team Lead",
          tlReviewedAt: now,
        },
      });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: payment.leadId,
          action: "PAYMENT_TL_VERIFIED",
          entityType: "RegistrationPayment",
          entityId: payment.id,
          summary: `Team Lead verified ₹${payment.amountInr} receipt for ${payment.lead.leadCode}`,
        },
        tx,
      );
      return saved;
    });
    if(!updated)return NextResponse.json({message:"A registration payment has already been approved."},{status:409});
    return NextResponse.json({ payment: { ...updated, receiptStoragePath: undefined } });
  }

  if (parsed.data.action === "ADMIN_APPROVE") {
    if(payment.amountInr!==2500)return NextResponse.json({message:"Check registration amount."},{status:409});
    if (!canApprove(payment.status,auth.actor.role)) {
      return NextResponse.json({ error: "CONFLICT", message: "Team lead verification is required first." }, { status: 409 });
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM leads WHERE id=${payment.leadId}::uuid FOR UPDATE`;
      const lead=await tx.lead.findUniqueOrThrow({where:{id:payment.leadId},include:{admissions:{take:1}}});
      if(payment.utrReference){
        const ref=payment.utrReference.trim().toUpperCase();
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${ref}))`;
        if(await tx.registrationPayment.findFirst({where:{utrReference:{equals:ref,mode:"insensitive"},status:"ADMIN_APPROVED"}}))return null;
      }
      if(await tx.registrationPayment.findFirst({where:{leadId:lead.id,status:"ADMIN_APPROVED"}}))return null;
      const saved = await tx.registrationPayment.update({
        where: { id: payment.id, status:"TL_VERIFIED" },
        data: {
          status: "ADMIN_APPROVED",
          adminReviewedById: auth.actor.id,
          adminNote: parsed.data.note?.trim() || "Final approval by "+auth.actor.role+"",
          adminReviewedAt: now,
        },
      });

      const credit=await conversionCredit(tx,lead.id);
      const year = new Date().getFullYear();
      const generatedAppNo =
        lead.applicationNo ?? `RS-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

      if (lead.admissions.length === 0) {
        const connectedCalls = await tx.callRecord.count({
          where: { leadId: payment.leadId, ...connectedCall },
        });
        await tx.admissionRecord.create({
          data: {
            ...credit, batchName:lead.batchPreference,
            leadId: payment.leadId,
            courseId: lead.courseId,
            admittedById: auth.actor.id,
            academicCycle: lead.academicCycle ?? "2026-27",
            studentIdCode: `RKS-${year}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
            coachingType: lead.coachingType,
            feeAmountInr: payment.amountInr,
            telecallingInfluenced: connectedCalls > 0,
            notes: `Auto-confirmed from approved ₹${payment.amountInr} registration fee (${payment.utrReference ?? payment.paymentMethod})`,
          },
        });
      } else if(!lead.admissions[0].creditOverridden && payment.amountInr===2500){
        await tx.admissionRecord.update({where:{id:lead.admissions[0].id},data:credit});
      }

      await tx.followUpTask.updateMany({
        where: { leadId: payment.leadId, status: "PENDING" },
        data: { status: "CANCELLED", notes: "Admission confirmed" },
      });
      await tx.lead.update({
        where: { id: payment.leadId },
        data: { stage: "ADMITTED", isUrgent: false, nextFollowUpAt: null, applicationNo: generatedAppNo },
      });

      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: payment.leadId,
          action: "PAYMENT_ADMIN_APPROVED",
          entityType: "RegistrationPayment",
          entityId: payment.id,
          summary: `Reviewer approved ₹${payment.amountInr} registration fee for ${payment.lead.leadCode}`,
        },
        tx,
      );
      return saved;
    });
    if(!updated)return NextResponse.json({message:"A registration payment has already been approved."},{status:409});
    after(()=>deliverReceipt(payment.id));
    return NextResponse.json({ payment: { ...updated, receiptStoragePath: undefined } });
  }

  // REJECT
  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.registrationPayment.update({
      where: { id: payment.id,status:payment.status },
      data: {
        status: "REJECTED",
        ...(isAdmin
          ? { adminReviewedById: auth.actor.id, adminNote: parsed.data.note?.trim() || "Rejected", adminReviewedAt: now }
          : { tlReviewedById: auth.actor.id, tlNote: parsed.data.note?.trim() || "Rejected by TL", tlReviewedAt: now }),
      },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: payment.leadId,
        action: "PAYMENT_REJECTED",
        entityType: "RegistrationPayment",
        entityId: payment.id,
        summary: `Rejected ₹${payment.amountInr} receipt for ${payment.lead.leadCode}: ${parsed.data.note?.trim() || "Needs valid proof"}`,
      },
      tx,
    );
    return saved;
  });

  return NextResponse.json({ payment: { ...updated, receiptStoragePath: undefined } });
  }catch(error){
    if((error as {code?:string}).code==="P2025")return NextResponse.json({message:"Receipt changed. Refresh before reviewing."},{status:409});
    throw error;
  }
}
