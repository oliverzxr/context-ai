import { useState, type FormEvent } from "react";
import { ArrowUpRight, BookOpen, Clock3, FlaskConical, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { geminiModels, type AiConnection, type Mode, type PlaygroundRun, type Settings } from "@/lib/contracts";
import { api } from "@/lib/client";
import { useLanguage } from "./language";

interface ConnectionProps {
  mode: Mode;
  connection: AiConnection;
  update: (value: AiConnection) => void;
}

export function ConnectionPanel({ mode, connection, update }: ConnectionProps) {
  const { t, locale } = useLanguage();
  const [access, setAccess] = useState("");
  const [key, setKey] = useState("");
  const [modelChoice, setModel] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const model = modelChoice ?? connection.generationModel ?? geminiModels[0];

  async function request(action: () => Promise<void>) {
    setPending(true);
    setError("");
    setSuccess("");
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : t("Connection failed.", "Falha na conexão.")); }
    finally { setPending(false); }
  }
  function unlock(event: FormEvent) {
    event.preventDefault();
    const token = access;
    setAccess("");
    void request(async () => update(await api<AiConnection>("ai/unlock", "POST", { token })));
  }
  function save(event: FormEvent) {
    event.preventDefault();
    const value = key.trim();
    setKey("");
    void request(async () => {
      update(await api<AiConnection>("ai/credential", "PUT", { key: value || undefined, model }));
      setSuccess(t("Credential verified and saved.", "Credencial verificada e salva."));
    });
  }

  return <section className="view-panel" aria-labelledby="provider-heading">
    <div className="view-heading"><div><h2 id="provider-heading">{t("AI provider", "Provedor de IA")}</h2>
      <p>{mode === "demo" ? t("Local demonstration", "Demonstração local") : mode === "byok" ? "Google Gemini · BYOK" : "Google Gemini"}</p></div>
      <Sparkles size={18} aria-hidden="true" />
    </div>
    <div className="provider-note">
      {mode === "demo" ? <p>{t("Replies quote indexed passages. The demo works without a key.", "As respostas citam passagens indexadas. A demonstração funciona sem chave.")}</p> :
        !connection.unlocked ? <form className="ai-form" onSubmit={unlock}>
          <p>{t("Enter the local access token configured on this machine.", "Digite o token de acesso local configurado nesta máquina.")}</p>
          <label>{t("Local access token", "Token de acesso local")}<input type="password" autoComplete="off" maxLength={256} value={access}
            onChange={(event) => setAccess(event.target.value)} required /></label>
          <button className="button primary" disabled={pending || !access.trim()}><KeyRound size={16} aria-hidden="true" /> {t("Unlock", "Desbloquear")}</button>
        </form> : <>
          <dl className="connection-facts">
            <div><dt>{t("Connection", "Conexão")}</dt><dd>{connection.keyConfigured ? t("Credential configured", "Credencial configurada") : t("Needs a key", "Chave necessária")}</dd></div>
            {connection.generationModel && <div><dt>{t("Generation", "Geração")}</dt><dd>{connection.generationModel}</dd></div>}
            <div><dt>Embeddings</dt><dd>{connection.embeddingModel}</dd></div>
            {connection.checkedAt && <div><dt>{t("Verified", "Verificada")}</dt><dd>{new Date(connection.checkedAt).toLocaleString(locale)}</dd></div>}
          </dl>
          {mode === "byok" && <form className="ai-form" onSubmit={save}>
            <a className="library-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">{t("Create a key in Google AI Studio", "Crie uma chave no Google AI Studio")} <ArrowUpRight size={14} aria-hidden="true" /></a>
            <label>{t("Gemini API key", "Chave da API Gemini")}
              <input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)}
                required={!connection.keyConfigured} maxLength={256} />
            </label>
            <label>{t("Generation model", "Modelo de geração")}
              <select value={model} onChange={(event) => setModel(event.target.value)}>
                {geminiModels.map((id) => <option key={id}>{id}</option>)}
              </select>
            </label>
            <button className="button primary" disabled={pending || (!key.trim() && (!connection.keyConfigured || model === connection.generationModel))}>
              <ShieldCheck size={16} aria-hidden="true" /> {t("Verify and save", "Verificar e salvar")}</button>
            <small>{t("Saving verifies both models and encrypts the key on the server.", "O salvamento verifica os dois modelos e criptografa a chave no servidor.")}</small>
          </form>}
          {connection.keyConfigured && <div className="ai-actions">
            <button className="button secondary" type="button" disabled={pending} onClick={() => void request(async () => {
              const result = await api<{ checkedAt: string }>("ai/test", "POST");
              update({ ...connection, checkedAt: result.checkedAt });
              setSuccess(t("Generation and embeddings responded.", "Geração e embeddings responderam."));
            })}>{t("Test connection", "Testar conexão")}</button>
            {mode === "byok" && <button className="button secondary" type="button" disabled={pending} onClick={() => void request(async () => {
              update(await api<AiConnection>("ai/credential", "DELETE"));
              setModel(undefined);
              setSuccess(t("Credential removed.", "Credencial removida."));
            })}>{t("Remove key", "Remover chave")}</button>}
          </div>}
        </>}
      {pending && <p role="status">{t("Working…", "Processando…")}</p>}
      {error && <p className="import-error" role="alert">{error}</p>}
      {success && <p className="connection-success" role="status">{success}</p>}
    </div>
  </section>;
}

export function Playground({ mode, settings, connection, openAgent }: {
  mode: Mode; settings: Settings; connection: AiConnection; openAgent: () => void;
}) {
  const { t, locale } = useLanguage();
  const [prompt, setPrompt] = useState("");
  const [instructions, setInstructions] = useState<string>();
  const [turns, setTurns] = useState<{ prompt: string; run: PlaygroundRun }[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const demo = mode === "demo";
  const ready = demo || (connection.unlocked && connection.keyConfigured);
  const last = turns.at(-1);

  async function send(event: FormEvent) {
    event.preventDefault();
    const value = prompt.trim();
    if (!value || pending || !ready) return;
    setError("");
    setPending(true);
    try {
      const history = turns.slice(-2).flatMap((turn) => [
        { role: "visitor", content: turn.prompt }, { role: "agent", content: turn.run.content.slice(0, 1500) },
      ]);
      const run = await api<PlaygroundRun>("playground", "POST", { content: value, history,
        settings: instructions?.trim() ? { ...settings, instructions: instructions.trim() } : undefined });
      setTurns((current) => [...current, { prompt: value, run }]);
      setPrompt("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("Unable to run the test.", "Não foi possível executar o teste."));
    } finally { setPending(false); }
  }

  return <div className="playground-layout">
    <section className="view-panel">
      <div className="view-heading"><div><h2>{t("Test session", "Sessão de teste")}</h2>
        <p>{demo ? t("Local extractive demo", "Demonstração extrativa local") : "Google Gemini"}</p></div>
        <button className="button secondary" type="button" disabled={!turns.length || pending} onClick={() => setTurns([])}>{t("Clear session", "Limpar sessão")}</button>
      </div>
      <div className="playground-turns" aria-live="polite">
        {!turns.length && <p>{t("Ask about an indexed document or try a question outside the knowledge base.", "Pergunte sobre um documento indexado ou sobre um assunto fora da base de conhecimento.")}</p>}
        {turns.map((turn, index) => <article key={index}>
          <strong>{turn.prompt}</strong><p>{turn.run.content}</p>
          {turn.run.citations.length > 0 && <ul>{turn.run.citations.map((citation) => {
            const target = `trial-evidence-${index}-${citation.id}`;
            return <li key={citation.id}><a className="library-link" href={`#${target}`} onClick={(event) => {
              const passage = document.getElementById(target);
              const details = passage?.closest("details");
              if (!passage || !details) return;
              event.preventDefault();
              details.open = true;
              passage.focus();
            }}>{citation.name}</a></li>;
          })}</ul>}
          {turn.run.simulatedHandoff && <p className="trial-handoff">{t("Simulated human handoff", "Encaminhamento humano simulado")}</p>}
          {turn.run.evidence.length > 0 && <details><summary>{t("Retrieved passages", "Passagens recuperadas")}</summary>
            {turn.run.evidence.map((item) => <blockquote id={`trial-evidence-${index}-${item.id}`} key={item.id} tabIndex={-1}><strong>{item.name}</strong><p>{item.excerpt}</p></blockquote>)}
          </details>}
        </article>)}
        {pending && <p role="status">{t("Running test…", "Executando teste…")}</p>}
        {error && <p className="import-error" role="alert">{error}</p>}
      </div>
      <form className="ai-form playground-form" onSubmit={send}>
        {!ready && <p><button type="button" className="library-link" onClick={openAgent}>{t("Configure Gemini in Agent settings", "Configure o Gemini em Agente")}</button></p>}
        <label>{t("Test question", "Pergunta de teste")}
          <textarea rows={2} maxLength={1500} value={prompt} onChange={(event) => setPrompt(event.target.value)} required />
        </label>
        {!demo && <details><summary>{t("Try different instructions", "Testar outras instruções")}</summary>
          <label>{t("Instructions for this test", "Instruções deste teste")}
            <textarea rows={3} maxLength={1200} value={instructions ?? settings.instructions}
              onChange={(event) => setInstructions(event.target.value)} /></label>
        </details>}
        <button className="button primary" disabled={pending || !ready || !prompt.trim()}><FlaskConical size={16} aria-hidden="true" />
          {t("Run test", "Executar teste")}</button>
      </form>
    </section>
    <section className="view-panel">
      <div className="view-heading"><div><h2>{t("Run details", "Detalhes da execução")}</h2>
        <p>{t("This session stays outside operational metrics.", "Esta sessão fica fora das métricas operacionais.")}</p></div></div>
      <div className="provider-note">
        {last ? <dl className="connection-facts">
          <div><dt>{t("Model", "Modelo")}</dt><dd>{last.run.generationModel}</dd></div>
          <div><dt>Embeddings</dt><dd>{last.run.embeddingModel}</dd></div>
          <div><dt><Clock3 size={14} aria-hidden="true" /> {t("Latency", "Latência")}</dt><dd>{last.run.latencyMs.toLocaleString(locale)} ms</dd></div>
          <div><dt><BookOpen size={14} aria-hidden="true" /> {t("Passages", "Passagens")}</dt><dd>{last.run.evidence.length}</dd></div>
        </dl> : <p>{t("Run a test to see the model, evidence count and latency.", "Execute um teste para ver o modelo, a quantidade de evidências e a latência.")}</p>}
      </div>
    </section>
  </div>;
}
