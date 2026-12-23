import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const WARM_INTERESTS = [
  "HIGHLY_INTERESTED",
  "INTERESTED",
  "WANTS_BROCHURE",
  "WANTS_DEMO",
  "WANTS_COUNSELLING",
  "NEEDS_PARENT_DISCUSSION",
  "CALLBACK_REQUESTED",
] as const;

const NOT_CONNECTED_STATUSES = [
  "NO_ANSWER",
  "BUSY",
  "SWITCHED_OFF",
  "NOT_REACHABLE",
  "OUT_OF_COVERAGE",
  "CALL_DROPPED",
] as const;

const CATEGORY_ENUM = z.enum(["untouched", "warm", "callbacks", "not_connected"]);
type HandoverCategory = z.infer<typeof CATEGORY_ENUM>;

const handoverSchema = z.object({
  fromAgentId: z.string().uuid(),
  categories: z.array(CATEGORY_ENUM).min(1).max(4),
  mode: z.enum(["reassign_team_rr", "manual_agent", "return_to_reserve"]),
  targetAgentId: z.string().uuid().optional().nullable(),
  markUrgent: z.boolean().default(true),
  preview: z.boolean().default(false),
  reason: z.string().trim().min(2).max(255).default("Absent caller priority handover"),
});

function baseActiveWhere(fromAgentId: string, teams?: string[]): Prisma.LeadWhereInput {
  return {
    assignedAgentId: fromAgentId,
    isDnc: false,
    allowCall: true,
    stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
    ...(teams ? { assignedTeamId: { in: teams } } : {}),
  };
}

function categoryWhere(cat: HandoverCategory): Prisma.LeadWhereInput {
  switch (cat) {
    case "untouched":
      return { latestConnectivity: null, followUpTasks: { none: { status: "PENDING" } } };
    case "warm":
      return { latestInterest: { in: [...WARM_INTERESTS] } };
    case "callbacks":
      return { followUpTasks: { some: { status: "PENDING" } } };
    case "not_connected":
      return {
        latestConnectivity: { in: [...NOT_CONNECTED_STATUSES] },
        OR: [{ latestInterest: null }, { latestInterest: { notIn: [...WARM_INTERESTS] } }],
      };
  }
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const fromAgentId = new URL(request.url).searchParams.get("fromAgentId") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fromAgentId)) {
    return NextResponse.json({ message: "Valid caller ID required." }, { status: 400 });
  }

  const isAdmin = isAdminRole(auth.actor.role);
  const teams = isAdmin ? undefined : Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));
  const caller = await prisma.user.findFirst({
    where: {
      id: fromAgentId,
      role: { in: ["TELECALLER", "COUNSELLOR"] },
      ...(teams ? { teamMemberships: { some: { teamId: { in: teams } } } } : {}),
    },
    select: { id: true, name: true },
  });
  if (!caller) {
    return NextResponse.json({ message: "Caller not found in your teams." }, { status: 403 });
  }

  const base = baseActiveWhere(fromAgentId, teams);
  const now = new Date();
  const [untouched, warm, callbacks, overdue, notConnected, allActive] = await Promise.all([
    prisma.lead.count({ where: { AND: [base, categoryWhere("untouched")] } }),
    prisma.lead.count({ where: { AND: [base, categoryWhere("warm")] } }),
    prisma.lead.count({ where: { AND: [base, categoryWhere("callbacks")] } }),
    prisma.lead.count({
      where: { AND: [base, { followUpTasks: { some: { status: "PENDING", dueAt: { lt: now } } } }] },
    }),
    prisma.lead.count({ where: { AND: [base, categoryWhere("not_connected")] } }),
    prisma.lead.count({ where: base }),
  ]);

  return NextResponse.json({
    caller,
    counts: { untouched, warm, callbacks, overdue, notConnected, allActive },
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const parsed = handoverSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? "Invalid handover request." },
      { status: 400 },
    );
  }

  const { fromAgentId, categories, mode, targetAgentId, markUrgent, preview, reason } = parsed.data;
  if (mode === "manual_agent" && !targetAgentId) {
    return NextResponse.json({ message: "Select a covering teammate." }, { status: 400 });
  }
  if (mode === "manual_agent" && targetAgentId === fromAgentId) {
    return NextResponse.json({ message: "Choose a different teammate to cover these leads." }, { status: 400 });
  }

  const isAdmin = isAdminRole(auth.actor.role);
  const teams = isAdmin ? undefined : Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const caller = await tx.user.findFirst({
          where: {
            id: fromAgentId,
            role: { in: ["TELECALLER", "COUNSELLOR"] },
            ...(teams ? { teamMemberships: { some: { teamId: { in: teams } } } } : {}),
          },
          select: { id: true, name: true, teamMemberships: { select: { teamId: true } } },
        });
        if (!caller) throw new Error("FORBIDDEN:Caller not found in your teams.");

        const where: Prisma.LeadWhereInput = {
          AND: [
            baseActiveWhere(fromAgentId, teams),
            { OR: categories.map((c) => categoryWhere(c)) },
          ],
        };

        const leads = await tx.lead.findMany({
          where,
          select: {
            id: true,
            assignedTeamId: true,
            latestInterest: true,
            isUrgent: true,
            customFields: true,
            followUpTasks: {
              where: { status: "PENDING" },
              select: { id: true, dueAt: true },
            },
          },
          orderBy: [{ id: "asc" }],
          take: 500,
        });

        const eligible = leads.filter(
          (l) => !(l.customFields && typeof l.customFields === "object" && "deletionFlag" in l.customFields),
        );

        if (preview) {
          return {
            count: eligible.length,
            callbackTasksCount: eligible.reduce((s, l) => s + l.followUpTasks.length, 0),
          };
        }

        if (eligible.length === 0) {
          throw new Error("EMPTY:No eligible leads found in the selected categories.");
        }

        const now = new Date();
        const isPriorityLead = (l: (typeof eligible)[number]) =>
          markUrgent &&
          (l.followUpTasks.length > 0 ||
            (l.latestInterest !== null && (WARM_INTERESTS as readonly string[]).includes(l.latestInterest)));

        if (mode === "return_to_reserve") {
          const ids = eligible.map((l) => l.id);
          const urgentIds = eligible.filter(isPriorityLead).map((l) => l.id);

          await tx.lead.updateMany({
            where: { id: { in: ids } },
            data: { assignedAgentId: null, assignedAt: null },
          });
          if (urgentIds.length > 0) {
            await tx.lead.updateMany({
              where: { id: { in: urgentIds } },
              data: { isUrgent: true },
            });
          }
          await tx.leadAssignment.createMany({
            data: ids.map((leadId) => ({
              leadId,
              fromAgentId,
              toAgentId: null,
              assignedById: auth.actor.id,
              mode: "SUPERVISOR_REASSIGN" as const,
              reason: `[Handover: ${categories.join(", ")}] ${reason}`,
            })),
          });
          await writeAuditLog(
            {
              actorId: auth.actor.id,
              entityType: "User",
              entityId: fromAgentId,
              action: "ABSENT_CALLER_HANDOVER",
              summary: `Moved ${ids.length} lead(s) (${categories.join(", ")}) from ${caller.name} to reserve`,
              metadata: { fromAgentId, mode, categories, count: ids.length, urgentCount: urgentIds.length, reason },
            },
            tx,
          );
          return { movedCount: ids.length, urgentCount: urgentIds.length, recipients: [] as { name: string; count: number }[] };
        }

        // Resolve covering teammate(s)
        let pool: { id: string; name: string; teamId: string | null }[] = [];
        if (mode === "manual_agent" && targetAgentId) {
          const target = await tx.user.findFirst({
            where: {
              id: targetAgentId,
              isActive: true,
              role: { in: ["TELECALLER", "COUNSELLOR"] },
              ...(teams ? { teamMemberships: { some: { teamId: { in: teams } } } } : {}),
            },
            select: { id: true, name: true, teamMemberships: { take: 1, select: { teamId: true } } },
          });
          if (!target) throw new Error("FORBIDDEN:Selected covering teammate is unavailable or outside your team.");
          pool = [{ id: target.id, name: target.name, teamId: target.teamMemberships[0]?.teamId ?? null }];
        } else {
          const callerTeams = caller.teamMemberships.map((m) => m.teamId);
          const teamFilter = teams ? teams : callerTeams.length > 0 ? callerTeams : undefined;
          const teammates = await tx.user.findMany({
            where: {
              id: { not: fromAgentId },
              isActive: true,
              role: { in: ["TELECALLER", "COUNSELLOR"] },
              ...(teamFilter ? { teamMemberships: { some: { teamId: { in: teamFilter } } } } : {}),
            },
            select: { id: true, name: true, teamMemberships: { take: 1, select: { teamId: true } } },
            orderBy: { name: "asc" },
          });
          if (teammates.length === 0) {
            throw new Error("EMPTY:No active teammates available in this team. Choose Return to reserve instead.");
          }
          pool = teammates.map((u) => ({
            id: u.id,
            name: u.name,
            teamId: u.teamMemberships[0]?.teamId ?? null,
          }));
        }

        const countsByRecipient = new Map<string, { name: string; count: number }>();
        let urgentCount = 0;

        for (let i = 0; i < eligible.length; i++) {
          const lead = eligible[i];
          const recipient = pool[i % pool.length];
          const priorityFlag = isPriorityLead(lead);
          if (priorityFlag) urgentCount += 1;

          await tx.lead.update({
            where: { id: lead.id },
            data: {
              assignedAgentId: recipient.id,
              assignedTeamId: lead.assignedTeamId ?? recipient.teamId,
              assignedAt: now,
              ...(priorityFlag ? { isUrgent: true } : {}),
            },
          });

          if (lead.followUpTasks.length > 0) {
            const overdueIds = lead.followUpTasks.filter((t) => t.dueAt < now).map((t) => t.id);
            const otherIds = lead.followUpTasks.filter((t) => t.dueAt >= now).map((t) => t.id);
            if (overdueIds.length > 0) {
              await tx.followUpTask.updateMany({
                where: { id: { in: overdueIds } },
                data: { assignedToId: recipient.id, priority: "URGENT" },
              });
            }
            if (otherIds.length > 0) {
              await tx.followUpTask.updateMany({
                where: { id: { in: otherIds } },
                data: { assignedToId: recipient.id, ...(markUrgent ? { priority: "HIGH" } : {}) },
              });
            }
          }

          await tx.leadAssignment.create({
            data: {
              leadId: lead.id,
              fromAgentId,
              toAgentId: recipient.id,
              assignedById: auth.actor.id,
              mode: "SUPERVISOR_REASSIGN",
              reason: `[Handover: ${categories.join(", ")}] ${reason}`,
            },
          });

          const entry = countsByRecipient.get(recipient.id) ?? { name: recipient.name, count: 0 };
          entry.count += 1;
          countsByRecipient.set(recipient.id, entry);
        }

        const recipients = [...countsByRecipient.values()];
        await writeAuditLog(
          {
            actorId: auth.actor.id,
            entityType: "User",
            entityId: fromAgentId,
            action: "ABSENT_CALLER_HANDOVER",
            summary: `Handed over ${eligible.length} lead(s) (${categories.join(", ")}) from ${caller.name} to ${recipients.map((r) => `${r.name}: ${r.count}`).join(", ")}`,
            metadata: { fromAgentId, mode, categories, count: eligible.length, urgentCount, recipients, reason },
          },
          tx,
        );

        return { movedCount: eligible.length, urgentCount, recipients };
      },
      { isolationLevel: "Serializable", timeout: 45000 },
    );

    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Handover failed";
    if (msg.startsWith("FORBIDDEN:")) {
      return NextResponse.json({ message: msg.slice(10) }, { status: 403 });
    }
    if (msg.startsWith("EMPTY:")) {
      return NextResponse.json({ message: msg.slice(6) }, { status: 409 });
    }
    if ((err as { code?: string }).code === "P2034") {
      return NextResponse.json({ message: "Queue changed concurrently. Refresh and retry." }, { status: 409 });
    }
    throw err;
  }
}
