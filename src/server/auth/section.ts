import { redirect } from "next/navigation";
import { getAuthenticatedActor, isAdminRole } from "./rbac";

export async function guardSection(kind:"admin"|"manager"|"report") {
  const actor = await getAuthenticatedActor();
  if (!actor) redirect("/login");
  if (isAdminRole(actor.role)) return;
  if (kind !== "admin" && actor.role === "SUPERVISOR") return;
  if (kind === "report" && ["MARKETING","AUDITOR"].includes(actor.role)) return;
  redirect("/");
}
