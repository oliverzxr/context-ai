import { WorkspaceApp } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function PrivatePage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams;
  return <WorkspaceApp privateAccount initialView={section === "account" ? "preferences" : "inbox"} />;
}
