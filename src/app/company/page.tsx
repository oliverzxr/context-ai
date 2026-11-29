import Link from "next/link";
import Script from "next/script";
import { headers } from "next/headers";
import { Brand } from "@/components/ui";
import { z } from "zod";
import { activeChannel, privateWebPreview, webAccess } from "@/server/web-channel";
import { settings } from "@/server/store";
import { authConfig } from "@/server/config";

export default async function Company({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const { channel } = await searchParams;
  const requestHeaders = await headers();
  const pt = requestHeaders.get("accept-language")?.toLowerCase().startsWith("pt");
  const privatePreview = privateWebPreview();
  let valid = z.uuid().safeParse(channel).success;
  let company = privatePreview ? (pt ? "Prévia de atendimento" : "Support preview") : "Fieldwork Supply";
  if (privatePreview && valid) {
    try {
      const { db, workspace } = await webAccess(new Request(authConfig()!.origin, { headers: requestHeaders }));
      const record = await activeChannel(db.query, channel!, workspace);
      company = (await settings(db.query, record.workspace, true)).profile?.company || company;
    } catch { valid = false; }
  }
  return <main className="entry-shell">
    <header className="entry-header"><div className="brand"><Brand /><span>{company}</span></div><Link href={privatePreview ? "/app" : "/demo"} className="library-link">ContextAI</Link></header>
    <div className="entry-grid">
      <section className="entry-story"><h1>{company}</h1><p>{privatePreview ? (pt ? "Prévia privada do chat de atendimento." : "Private preview of the support chat.") :
        (pt ? "Loja fictícia para demonstrar o atendimento incorporado do ContextAI." : "A fictional store for trying the ContextAI website chat.")}</p></section>
      <section className="entry-access"><h2>{pt ? "Atendimento ao cliente" : "Customer support"}</h2>
        <p>{privatePreview ? (valid ? (pt ? "Abra o chat para testar o atendimento deste workspace." : "Open the chat to test this workspace’s support.") :
          (pt ? "Este chat não está disponível para esta sessão." : "This chat is unavailable for this session.")) :
          valid ? (pt ? "Abra o chat no canto da tela. Pergunte sobre devoluções ou peça para falar com um atendente." :
          "Open the chat to ask about returns or speak to an operator.") :
          (pt ? "Para testar o chat, ative o canal web em Integrações e abra o site fictício usando o link gerado." :
            "To try the chat, enable the web channel in Integrations and follow the fictitious website link.")}</p></section>
    </div>
    {valid && <Script id="fieldwork-contextai-widget" src="/contextai-widget.js" data-channel={channel} data-locale={pt ? "pt-BR" : "en-US"} strategy="afterInteractive" />}
  </main>;
}
