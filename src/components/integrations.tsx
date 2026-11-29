"use client";

import { Code2, ExternalLink, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { WebChannel } from "@/lib/contracts";
import { api, workspaceError } from "@/lib/client";
import { useLanguage } from "./language";

export function Integrations({ privatePreview = false }: { privatePreview?: boolean } = {}) {
  const { locale, t } = useLanguage();
  const [channel, setChannel] = useState<WebChannel>();
  const [enabled, setEnabled] = useState(false);
  const [origins, setOrigins] = useState("");
  const [accent, setAccent] = useState<WebChannel["accent"]>("blue");
  const [base, setBase] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<WebChannel>("integrations/web").then((result) => {
      if (!active) return;
      setBase(window.location.origin);
      setChannel(result);
      setEnabled(result.enabled);
      setOrigins(result.origins.join("\n") || window.location.origin);
      setAccent(result.accent);
    }).catch((failure) => { if (active) setError(workspaceError(failure, document.documentElement.lang)); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const settings = await api<WebChannel>("integrations/web", "PUT", {
        enabled, origins: [...new Set(origins.split(/\s+/).filter(Boolean))], accent,
      });
      setChannel(settings);
      setNotice(t("Channel settings saved.", "Configurações do canal salvas."));
    } catch (failure) { setError(workspaceError(failure, locale)); }
    finally { setBusy(false); }
  }
  const snippet = channel?.enabled && channel.id ? `<script src="${base}/contextai-widget.js" data-channel="${channel.id}" defer></script>` : "";
  return <div className="settings-layout web-integrations">
    <section className="view-panel" aria-labelledby="web-title">
      <div className="view-heading"><div><h2 id="web-title">{t("Web support channel", "Canal de atendimento web")}</h2>
        <p>{t("Embed a visitor chat on a website and answer from the Inbox.", "Incorpore um chat em um site e responda pelo Inbox.")}</p></div><Code2 size={21} aria-hidden="true" /></div>
      {!channel ? <div className="provider-note" role="status">{!error && <LoaderCircle className="spin" size={17} aria-label={t("Loading", "Carregando")} />}</div> :
        !channel.available ? <div className="provider-note web-instructions">
          <p>{t("This instance keeps the web channel disabled. The local demo uses fictional data and calls no AI provider.",
            "Esta instância mantém o canal web desativado. A demonstração local usa dados fictícios e não chama um provedor de IA.")}</p>
          <Link href="/demo" className="button secondary">{t("Open the demo workspace", "Abrir workspace demonstrativo")}</Link>
        </div> :
          <form className="ai-form workspace-profile-form" onSubmit={save}>
            <p className="channel-status" data-active={channel.enabled} role="status">{channel.enabled ? t("Channel active", "Canal ativo") : t("Channel inactive", "Canal inativo")}</p>
            {privatePreview && <p className="agent-hint">{t("Local preview only. Sign in as the workspace owner to open the widget. Gemini uses the key saved in this workspace.",
              "Prévia local. Entre como proprietário do workspace para abrir o widget. O Gemini usa a chave salva neste workspace.")}</p>}
            <label className="agent-check"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
              {t("Enable web channel", "Ativar canal web")}</label>
            <label>{t("Allowed website origins", "Origens de site autorizadas")}
              <textarea rows={3} maxLength={2550} value={origins} aria-describedby="web-origin-help" onChange={(event) => setOrigins(event.target.value)} />
            </label>
            <small id="web-origin-help">{privatePreview ?
              t("Use a localhost origin on the same protocol. Keep this instance’s origin to test the fictitious site.", "Use uma origem localhost no mesmo protocolo. Mantenha a origem desta instância para testar o site fictício.") :
                t("One origin per line, including https://. The fictitious site uses this instance’s origin.", "Uma origem por linha, incluindo https://. O site fictício usa a origem desta instância.")}</small>
            <label>{t("Accent", "Cor de destaque")}<select value={accent} onChange={(event) => setAccent(event.target.value === "slate" ? "slate" : "blue")}>
              <option value="blue">{t("Blue", "Azul")}</option><option value="slate">{t("Slate", "Ardósia")}</option>
            </select></label>
            <button className="button primary" disabled={busy}>{t("Save channel", "Salvar canal")}</button>
          </form>}
      {error && <p className="provider-note import-error" role="alert">{error}</p>}
      {notice && <p className="provider-note connection-success" role="status">{notice}</p>}
    </section>
    <section className="view-panel" aria-labelledby="install-title">
      <div className="view-heading"><div><h2 id="install-title">{t("Install the widget", "Instale o widget")}</h2>
        <p>{t("The channel ID is public. Visitor messages use a separate session.", "O ID do canal é público. As mensagens usam uma sessão separada para cada visitante.")}</p></div></div>
      <div className="provider-note web-instructions">
        {channel?.id && <p>{t("Public channel ID", "ID público do canal")} <code>{channel.id}</code></p>}
        {snippet ? <>
          <label className="ai-form">{t("Embed code", "Código de incorporação")}<textarea className="embed-code" rows={3} readOnly value={snippet} onFocus={(event) => event.currentTarget.select()} /></label>
          <button className="button secondary" type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(snippet);
              setNotice(t("Embed code copied.", "Código copiado."));
            } catch { setNotice(t("Select the embed code and copy it manually.", "Selecione o código para copiá-lo manualmente.")); }
          }}>{t("Copy code", "Copiar código")}</button>
          <p>{t("Paste the snippet before the closing body tag on an allowed origin.", "Cole o código antes do fechamento de body em uma origem autorizada.")}</p>
          {channel?.origins.includes(base) && <a className="button secondary" href={`/company?channel=${channel.id}`} target="_blank" rel="noreferrer">
            {t("Open fictitious website", "Abrir site fictício")} <ExternalLink size={15} aria-hidden="true" /></a>}
        </> : channel && <p>{channel.available ?
          t("Enable and save the channel to generate the embed code.", "Ative e salve o canal para gerar o código de incorporação.") :
          t("In the local demo, open Integrations, enable the channel, then open the fictitious site after saving.", "Na demonstração local, abra Integrações, ative o canal e abra o site fictício depois de salvar.")}</p>}
      </div>
    </section>
  </div>;
}
