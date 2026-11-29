import { WorkspaceApp } from "@/components/workspace";
import { workspaceView } from "@/lib/contracts";

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return <WorkspaceApp initialView={workspaceView((await searchParams).view)} />;
}
