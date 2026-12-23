import { NextResponse } from "next/server";
import { requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const digest = process.env.CRM_ANDROID_APK_SHA256?.trim() ?? "";
  const available = /^[0-9a-f]{64}$/i.test(digest);
  const parsedCode = Number.parseInt(process.env.CRM_ANDROID_VERSION_CODE ?? "5", 10);
  const latestVersionCode = Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : 5;
  const latestVersionName = process.env.CRM_ANDROID_VERSION_NAME?.trim() || "0.5.0";
  const releaseNotes =
    process.env.CRM_ANDROID_RELEASE_NOTES?.trim() ||
    "Persistent login session across restarts, Absent Caller Priority Handover, mobile-friendly My Team & Team Desk cards, and cleaner Call Reports.";

  return NextResponse.json(
    {
      available,
      latestVersionCode: available ? latestVersionCode : 0,
      latestVersionName: available ? latestVersionName : null,
      sha256: available ? digest.toLowerCase() : null,
      releaseNotes: available ? releaseNotes : null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
