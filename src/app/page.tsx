import { singleMode } from "@/server/auth/single";
import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/server/auth/rbac";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    redirect("/login");
  }
  if (actor.mustChangePassword) {
    redirect("/change-password");
  }
  if (actor.role === "TELECALLER") {
    redirect("/workspace");
  }
  if (actor.role === "SUPERVISOR") {
    redirect("/team-lead");
  }
  if (actor.role === "SUPER_ADMIN" || actor.role === "ADMIN") {
    redirect(singleMode() || process.env.CRM_AUTH_MODE === "staff" ? "/crm" : "/command");
  }
  redirect(actor.role==="AUDITOR"?"/admissions":actor.role==="COUNSELLOR"?"/reports":"/overview");
}
