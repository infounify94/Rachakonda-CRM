import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const courses = await prisma.course.findMany({
    where: { isActive: true },
    select: { id: true, code: true, name: true, category: true },
    orderBy: { code: "asc" },
  });

  return NextResponse.json({ courses });
}
