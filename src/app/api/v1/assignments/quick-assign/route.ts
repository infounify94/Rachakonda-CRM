import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { allocate } from "@/server/modules/assignments/assignment-engine";
import { allocationConflict, pickBatch } from "@/server/modules/assignments/batch";

export const dynamic = "force-dynamic";

const quickAssignSchema = z.object({
  count: z.number().int().min(1).max(100).default(10),
  district: z.string().max(100).optional().nullable(),
  mode: z.enum(["MANUAL", "ROUND_ROBIN"]).default("MANUAL"),
  targetAgentId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().min(2).max(200).optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:assign" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const parsed = quickAssignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? "Invalid quick-assign request" },
      { status: 400 },
    );
  }

  const { count, district, mode, targetAgentId, reason } = parsed.data;
  if (mode === "MANUAL" && !targetAgentId) {
    return NextResponse.json({ message: "Select a telecaller to assign leads to." }, { status: 400 });
  }

  const isAdmin = isAdminRole(auth.actor.role);
  const allowedTeams = isAdmin
    ? undefined
    : Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]));

  if (!isAdmin && (!allowedTeams || allowedTeams.length === 0)) {
    return NextResponse.json({ message: "You are not assigned to an active team." }, { status: 403 });
  }

  try {
    const out = await prisma.$transaction(
      async (tx) => {
        let targetTeamIds: string[] = allowedTeams ?? [];
        if (mode === "MANUAL" && targetAgentId) {
          const targetUser = await tx.user.findFirst({
            where: {
              id: targetAgentId,
              isActive: true,
              role: { in: ["TELECALLER", "COUNSELLOR"] },
              ...(allowedTeams ? { teamMemberships: { some: { teamId: { in: allowedTeams } } } } : {}),
            },
            select: { id: true, name: true, teamMemberships: { select: { teamId: true } } },
          });
          if (!targetUser) {
            throw new Error("FORBIDDEN:Selected telecaller is inactive or not in your team.");
          }
          if (isAdmin && targetUser.teamMemberships.length > 0) {
            targetTeamIds = targetUser.teamMemberships.map((m) => m.teamId);
          }
        }

        const pickedIds = await pickBatch(
          tx,
          count,
          targetTeamIds,
          [],
          district?.trim() || null,
        );

        if (pickedIds.length === 0) {
          throw new Error(
            district?.trim()
              ? `EMPTY:No unassigned leads left in ${district.trim()}. Choose Any District.`
              : "EMPTY:No eligible unassigned leads left in the reserve pool.",
          );
        }

        const res = await allocate(tx, {
          pool: "unassigned",
          leadIds: pickedIds,
          targetAgentId: mode === "MANUAL" ? targetAgentId : null,
          allowedTeamIds: allowedTeams,
          mode,
          reason:
            reason ||
            `Quick assign (${pickedIds.length}${district?.trim() ? `, ${district.trim()}` : ""})`,
          actorId: auth.actor.id,
        });

        return {
          assignedCount: res.assigned.length,
          skippedCount: res.skipped.length,
          assigned: res.assigned,
          skipped: res.skipped,
        };
      },
      { isolationLevel: "Serializable", timeout: 30000 },
    );

    return NextResponse.json(out);
  } catch (err) {
    if (allocationConflict(err)) {
      return NextResponse.json({ message: "Pool changed concurrently. Refresh and retry." }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : "Could not assign leads";
    if (msg.startsWith("FORBIDDEN:")) {
      return NextResponse.json({ message: msg.slice(10) }, { status: 403 });
    }
    if (msg.startsWith("EMPTY:")) {
      return NextResponse.json({ message: msg.slice(6) }, { status: 409 });
    }
    throw err;
  }
}
