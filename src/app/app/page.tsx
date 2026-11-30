import { WorkspaceApp } from "@/components/workspace";
import { workspaceView } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export default async function PrivatePage({ searchParams }: { searchParams: Promise<{ section?: string; view?: string }> }) {
  const { section, view } = await searchParams;
  return <WorkspaceApp privateAccount initialView={workspaceView(view, section === "account")} />;
}
