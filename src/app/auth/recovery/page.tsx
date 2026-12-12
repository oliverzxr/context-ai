import { Entry } from "@/components/entry";
import { pageAccountAccess } from "@/server/auth";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RecoveryPage() {
  const access = await pageAccountAccess();
  if (!access.enabled) redirect("/");
  return <Entry {...access} initial="recover" />;
}
