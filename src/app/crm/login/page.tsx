import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/server/auth/rbac";
import { singleMode } from "@/server/auth/single";
import Login from "./Login";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ logged_out?: string }> }) {

  if (await getAuthenticatedActor()) redirect(singleMode() ? "/crm" : "/");
  return <Login staff={!singleMode()} isLoggedOut={(await searchParams).logged_out === "true"} />;
}
