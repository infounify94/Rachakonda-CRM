import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  let dbConnected = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbConnected = true;
  } catch {
    dbConnected = false;
  }

  return NextResponse.json(
    {
      ok: dbConnected,
      service: "crm-rachakonda",
      version: "0.1.0-phase1",
      database: dbConnected ? "connected" : "unreachable",
      telephonyProvider: process.env.TELEPHONY_PROVIDER ?? "sandbox",
      timestamp: new Date().toISOString(),
    },
    { status: dbConnected ? 200 : 503 },
  );
}
