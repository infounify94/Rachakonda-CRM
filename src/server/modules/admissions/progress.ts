import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { startOfIstDay } from "@/lib/date-ist";

export const loggedCall = { provider: "manual", connectivityDisposition: { not: null } } as const;
export const connectedCall = { provider: "manual", connectivityDisposition: "CONNECTED" } as const;

export function admissionWindow(days: number, now = new Date()) {
  const today = startOfIstDay(now).getTime();
  return { gte: new Date(today - (days - 1) * 86400000), lt: new Date(today + 86400000) };
}

export async function admissionProgress(scope: Prisma.LeadWhereInput, now = new Date()) {
  const enrolledAt = admissionWindow(1, now);
  const rows = await prisma.lead.groupBy({
    by: ["assignedAgentId"],
    where: { AND: [scope, { admissions: { some: { enrolledAt } } }] },
    _count: { _all: true },
  });
  const byOwner = new Map(rows.map(row => [row.assignedAgentId, row._count._all]));
  return { total: rows.reduce((sum,row) => sum + row._count._all, 0), byOwner };
}
