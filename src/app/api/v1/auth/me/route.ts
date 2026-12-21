import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { allowPasswordRotationPending: true });
  if ("errorResponse" in auth) return auth.errorResponse;

  const user = await prisma.user.findUnique({
    where: { id: auth.actor.id },
    select: {
      id: true,
      name: true,
      email: true,
      phoneE164: true,
      role: true,
      mustChangePassword: true,
      maxActiveLeads: true,
      preferredLanguages: true,
      teamMemberships: {
        select: {
          team: { select: { id: true, name: true } },
        },
      },
    },
  });

  return NextResponse.json({ user });
}
