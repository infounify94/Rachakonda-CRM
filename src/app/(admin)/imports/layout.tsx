import { redirect } from "next/navigation";
import { getAuthenticatedActor, isAdminRole } from "@/server/auth/rbac";

export default async function ImportsLayout({ children }: { children: React.ReactNode }) {
  const actor = await getAuthenticatedActor();
  if (!actor) redirect("/login");
  if (!isAdminRole(actor.role)) {
    if (actor.role === "TELECALLER") redirect("/workspace");
    if (actor.role === "SUPERVISOR") redirect("/team-lead");
    redirect("/overview");
  }
  return <>{children}</>;
}
