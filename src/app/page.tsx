import { Entry } from "@/components/entry";
import { authConfig } from "@/server/config";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; updated?: string }> }) {
  const { view, updated } = await searchParams;
  return <Entry enabled={!!authConfig()} initial={view === "recover" ? "recover" : "login"} updated={updated === "1"} />;
}
