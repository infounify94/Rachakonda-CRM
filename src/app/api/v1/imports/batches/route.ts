import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:import" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const batches = await prisma.leadImportBatch.findMany({
    include: {
      importedBy: { select: { id: true, name: true, email: true } },
      source: { select: { id: true, code: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return NextResponse.json({ batches });
}
