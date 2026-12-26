import {receiptScope} from "@/server/auth/rbac";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import type { PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_BYTES = 5 * 1024 * 1024;
const RECEIPT_DIR = path.join(process.cwd(), "storage", "receipts");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const page=Math.min(100000,Math.max(1,parseInt(url.searchParams.get("page")||"1")||1));
  const statusParam = url.searchParams.get("status") as PaymentStatus | null;
  const scopeWhere = receiptScope(auth.actor);

  const where: Prisma.RegistrationPaymentWhereInput = {
    lead: scopeWhere,
    ...(statusParam && ["PENDING_TL", "TL_VERIFIED", "ADMIN_APPROVED", "REJECTED"].includes(statusParam)
      ? { status: statusParam }
      : {}),
  };

  const payments = await prisma.registrationPayment.findMany({
    where,
    include: {
      lead: {
        select: {
          id: true,
          leadCode: true,
          studentName: true,
          course: { select: { code: true } },
          assignedTeam: { select: { id: true, name: true } },
        },
      },
      uploadedBy: { select: { id: true, name: true, role: true } },
      tlReviewedBy: { select: { id: true, name: true } },
      adminReviewedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    skip:(page-1)*50,take:50,
  });
  const studentDetails=["AUDITOR","SUPER_ADMIN","ADMIN"].includes(auth.actor.role)?await prisma.studentInvite.findMany({
    where:{leadId:{in:payments.map(p=>p.leadId)},used:true},select:{leadId:true,address:true,idLastFour:true}
  }):[];
  const stats=await prisma.registrationPayment.groupBy({by:["status"],where:{lead:scopeWhere},_count:{_all:true},_sum:{amountInr:true}});
  const count=(status:string)=>stats.find(s=>s.status===status)?._count._all??0;
  const amount=(status:string)=>stats.find(s=>s.status===status)?._sum.amountInr??0;
  const totals={pendingTlCount:count("PENDING_TL"),tlVerifiedCount:count("TL_VERIFIED"),adminApprovedCount:count("ADMIN_APPROVED"),
    rejectedCount:count("REJECTED"),approvedAmountInr:amount("ADMIN_APPROVED"),pendingAmountInr:amount("PENDING_TL")+amount("TL_VERIFIED")};
  return NextResponse.json({
    pages:Math.ceil((statusParam?count(statusParam):stats.reduce((a,b)=>a+b._count._all,0))/50),
    totals,
    items: payments.map((p) => ({
      ...p,
      lead:p.lead,studentDetails:studentDetails.find(d=>d.leadId===p.leadId),
      hasReceiptFile: Boolean(p.receiptStoragePath),
      receiptStoragePath: undefined,
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "followups:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "INVALID_FORM", message: "Submit payment details using multipart form data" },
      { status: 400 },
    );
  }

  const leadId = String(formData.get("leadId") ?? "").trim();
  if (!UUID_RE.test(leadId)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Select a valid student lead" }, { status: 400 });
  }

  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id: leadId }, scopeWhere] },
    select: { id: true, leadCode: true, studentName: true, admissionFormSubmittedAt: true },
  });
  if (!lead) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Lead not found or access denied" }, { status: 404 });
  }

  if(await prisma.registrationPayment.findFirst({where:{leadId,status:{not:"REJECTED"}}}))
    return NextResponse.json({message:"A registration receipt already exists or is awaiting review."},{status:409});
  const rawAmount = Number(formData.get("amountInr") ?? 2500);
  if(rawAmount!==2500)return NextResponse.json({message:"Registration requires INR 2,500."},{status:400});
  const amountInr=2500;
  const paymentMethod = String(formData.get("paymentMethod") ?? "UPI").slice(0, 40).toUpperCase();
  const utrReference = String(formData.get("utrReference") ?? "").trim().slice(0, 120) || null;
  const file = formData.get("receipt");

  if (lead.admissionFormSubmittedAt && (rawAmount !== 2500 || !(file instanceof File) || !file.size)) {
    return NextResponse.json({ message: "Attach the ₹2,500 registration receipt." }, { status: 400 });
  }

  let receiptFileName: string | null = null;
  let receiptMimeType: string | null = null;
  let receiptStoragePath: string | null = null;

  if (file instanceof File && file.size > 0) {
    if (!ALLOWED_MIME.has(file.type)) {
      return NextResponse.json(
        { error: "UNSUPPORTED_FILE", message: "Upload JPG, PNG, WebP, or PDF receipt screenshot only" },
        { status: 400 },
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "FILE_TOO_LARGE", message: "Receipt screenshot must be 5 MB or smaller" },
        { status: 400 },
      );
    }

    await fs.mkdir(RECEIPT_DIR, { recursive: true });
    const ext =
      file.type === "application/pdf"
        ? "pdf"
        : file.type === "image/png"
          ? "png"
          : file.type === "image/webp"
            ? "webp"
            : "jpg";
    const storedName = `${crypto.randomUUID()}.${ext}`;
    const fullPath = path.join(RECEIPT_DIR, storedName);
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(fullPath, buffer);

    receiptFileName = file.name.slice(0, 255);
    receiptMimeType = file.type;
    receiptStoragePath = storedName;
  }

  const created = await prisma.$transaction(async (tx) => {
    // Serialize concurrent uploads for the same student before creating a receipt.
    await tx.$queryRaw`SELECT id FROM leads WHERE id = ${lead.id}::uuid FOR UPDATE`;
    if (await tx.registrationPayment.findFirst({ where: { leadId, status: { not: "REJECTED" } } })) return null;
    const payment = await tx.registrationPayment.create({
      data: {
        leadId: lead.id,
        uploadedById: auth.actor.id,
        amountInr,
        paymentMethod,
        utrReference,
        receiptFileName,
        receiptMimeType,
        receiptStoragePath,
        status: "PENDING_TL",
      },
    });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "PAYMENT_RECEIPT_UPLOADED",
        entityType: "RegistrationPayment",
        entityId: payment.id,
        summary: `Uploaded ₹${amountInr} registration fee receipt (${paymentMethod}${utrReference ? ` · UTR ${utrReference}` : ""})`,
      },
      tx,
    );
    return payment;
  });
  if (!created) {
    if (receiptStoragePath) await fs.unlink(path.join(RECEIPT_DIR, receiptStoragePath)).catch(() => {});
    return NextResponse.json({ message: "A registration receipt already exists." }, { status: 409 });
  }

  return NextResponse.json(
    {
      payment: {
        ...created,
        hasReceiptFile: Boolean(created.receiptStoragePath),
        receiptStoragePath: undefined,
      },
    },
    { status: 201 },
  );
}
