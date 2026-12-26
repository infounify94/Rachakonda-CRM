import {receiptScope} from "@/server/auth/rbac";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

const RECEIPT_DIR = path.join(process.cwd(), "storage", "receipts");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid payment id" }, { status: 400 });
  }

  const scopeWhere = receiptScope(auth.actor);
  const payment = await prisma.registrationPayment.findFirst({
    where: { id, lead: scopeWhere },
    select: { receiptStoragePath: true, receiptMimeType: true, receiptFileName: true },
  });
  if (!payment || !payment.receiptStoragePath) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Receipt file not found" }, { status: 404 });
  }

  const safeName = path.basename(payment.receiptStoragePath);
  const fullPath = path.join(RECEIPT_DIR, safeName);
  const data = await fs.readFile(fullPath).catch(() => null);
  if (!data) {
    return NextResponse.json({ error: "FILE_MISSING", message: "Receipt file missing from storage" }, { status: 404 });
  }

  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": payment.receiptMimeType ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${(payment.receiptFileName ?? safeName).replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
}
