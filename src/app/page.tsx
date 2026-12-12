import { Entry } from "@/components/entry";
import { pageAccountAccess } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; updated?: string }> }) {
  const { view, updated } = await searchParams;
  return <Entry {...await pageAccountAccess()}
    initial={view === "recover" ? "recover" : "login"} updated={updated === "1"} />;
}
