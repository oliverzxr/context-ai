import { Entry } from "@/components/entry";
import { authConfig } from "@/server/config";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function RecoveryPage() {
  if (!authConfig()) redirect("/");
  return <Entry enabled initial="recover" />;
}
