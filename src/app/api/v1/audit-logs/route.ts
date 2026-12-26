import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "audit:read" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const logs = await prisma.auditLog.findMany({
    where: isSupervisor
      ? {
          leadId: { not: null },
          lead: scopeWhere,
        }
      : auth.actor.role==="SUPER_ADMIN" ? undefined : {OR:[{leadId:null},{lead:scopeWhere}]},
    include: {
      actor: { select: { id: true, name: true, email: true, role: true } },
      lead: { select: { id: true, leadCode: true, studentName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json({ logs });
}
