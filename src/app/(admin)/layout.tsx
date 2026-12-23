import { singleMode } from "@/server/auth/single";
import React from "react";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/layout/AdminShell";
import { getAuthenticatedActor } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export default async function AdminGroupLayout({ children }: { children: React.ReactNode }) {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    redirect(singleMode() ? "/crm/login" : "/login");
  }
  if (actor.mustChangePassword) {
    redirect("/change-password");
  }

  return (
    <AdminShell
      actor={{
        id: actor.id,
        single: singleMode(),
        androidRelease: /^[a-f0-9]{64}$/i.test(process.env.CRM_ANDROID_APK_SHA256 ?? ""),
        name: actor.name,
        email: actor.email,
        role: actor.role,
      }}
    >
      {children}
    </AdminShell>
  );
}
