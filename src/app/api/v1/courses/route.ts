import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";

export const dynamic = "force-dynamic";

const courseSchema = z.object({
  code: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  category: z.string().min(2).max(80).default("Coaching"),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const courses = await prisma.course.findMany({
    where: { isActive: true },
    orderBy: { code: "asc" },
  });
  return NextResponse.json({ courses });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "settings:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = courseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "VALIDATION_ERROR", message: "Invalid course payload" }, { status: 400 });
  }

  const code = parsed.data.code.trim().toUpperCase();
  const course = await prisma.course.upsert({
    where: { code },
    update: { name: parsed.data.name.trim(), category: parsed.data.category.trim(), isActive: true },
    create: { code, name: parsed.data.name.trim(), category: parsed.data.category.trim() },
  });

  await writeAuditLog({
    actorId: auth.actor.id,
    action: "COURSE_UPSERTED",
    entityType: "Course",
    entityId: course.id,
    summary: `Saved course ${course.code} — ${course.name}`,
  });

  return NextResponse.json({ course }, { status: 201 });
}
