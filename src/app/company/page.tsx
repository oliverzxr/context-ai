import Link from "next/link";
import Script from "next/script";
import { headers } from "next/headers";
import { Brand } from "@/components/ui";

export default async function Company({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const { channel } = await searchParams;
  const valid = typeof channel === "string" && /^[0-9a-f-]{36}$/i.test(channel);
  const pt = (await headers()).get("accept-language")?.toLowerCase().startsWith("pt");
  return <main className="entry-shell">
    <header className="entry-header"><div className="brand"><Brand /><span>Fieldwork Supply</span></div><Link href="/demo" className="library-link">ContextAI</Link></header>
    <div className="entry-grid">
      <section className="entry-story"><h1>Fieldwork Supply</h1><p>{pt ? "Loja fictícia para demonstrar o atendimento incorporado do ContextAI." : "A fictional store for trying the ContextAI website chat."}</p></section>
      <section className="entry-access"><h2>{pt ? "Atendimento ao cliente" : "Customer support"}</h2>
        <p>{valid ? (pt ? "Abra o chat no canto da tela. Pergunte sobre devoluções ou peça para falar com um atendente." :
          "Open the chat to ask about returns or speak to an operator.") :
          (pt ? "Para testar o chat, ative o canal web em Integrações e abra o site fictício usando o link gerado." :
            "To try the chat, enable the web channel in Integrations and follow the fictitious website link.")}</p></section>
    </div>
    {valid && <Script id="fieldwork-contextai-widget" src="/contextai-widget.js" data-channel={channel} data-locale={pt ? "pt-BR" : "en-US"} strategy="afterInteractive" />}
  </main>;
}
