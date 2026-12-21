import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface WriteAuditInput {
  actorId?: string | null;
  leadId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

export async function writeAuditLog(
  input: WriteAuditInput,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
) {
  return tx.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      leadId: input.leadId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      metadata: input.metadata ?? undefined,
      ipAddress: input.ipAddress ?? null,
    },
  });
}
