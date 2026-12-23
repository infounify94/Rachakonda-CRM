import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { requireApiAuth } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export async function GET(request:Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;
  const digest = process.env.CRM_ANDROID_APK_SHA256;
  if (!digest || !/^[0-9a-f]{64}$/i.test(digest)) return new Response(null,{status:404});
  const apk = await readFile("storage/android/Rachakonda.apk").catch(()=>null);
  if (!apk || createHash("sha256").update(apk).digest("hex")!==digest.toLowerCase()) {
    return new Response("Android update unavailable. Contact your administrator.",{status:503});
  }
  return new Response(new Uint8Array(apk),{headers:{
    "Content-Type":"application/vnd.android.package-archive",
    "Content-Disposition":'attachment; filename="Rachakonda.apk"',
    "Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff",
  }});
}
