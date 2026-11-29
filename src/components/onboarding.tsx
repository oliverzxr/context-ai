"use client";

import { BookOpen, Check, FlaskConical, LoaderCircle, Settings2, Sparkles, Zap } from "lucide-react";
import type { Workspace } from "@/lib/contracts";
import { useLanguage } from "./language";

type SetupView = "preferences" | "agent" | "knowledge" | "playground";

export function Onboarding({ workspace, busy, closing, navigate, hide }: {
  workspace: Workspace; busy: boolean; closing: boolean; navigate: (view: SetupView, provider?: boolean) => void; hide: () => void;
}) {
  const { t } = useLanguage();
  const steps = workspace.account?.onboardingSteps ?? [];
  const agent = workspace.settings;
  const providerDisabled = workspace.ai.disabled === true;
  const items = [
    { key: "workspace", view: "preferences", icon: Settings2, title: t("Name workspace", "Nomear workspace"),
      description: t("Give your support workspace a name.", "Dê um nome ao seu espaço de atendimento."),
      done: steps.includes("workspace") || workspace.account?.workspaceName !== "My workspace", unavailable: false },
    { key: "agent", view: "agent", icon: Sparkles, title: t("Customize agent", "Personalizar agente"),
      description: t("Set how your agent introduces itself and replies.", "Defina como seu agente se apresenta e responde."),
      done: steps.includes("agent") || agent.name !== "Assistente" || !!agent.instructions || !!Object.keys(agent.profile ?? {}).length, unavailable: false },
    { key: "provider", view: "agent", icon: Zap, title: t("Connect Gemini", "Conectar Gemini"),
      description: t("Connect your own key for AI responses.", "Conecte sua chave para gerar respostas com IA."),
      done: workspace.ai.keyConfigured, unavailable: providerDisabled },
    { key: "documents", view: "knowledge", icon: BookOpen, title: t("Import documents", "Importar documentos"),
      description: t("Add sources your agent can cite.", "Adicione fontes que o agente pode citar."),
      done: workspace.documents.length > 0, unavailable: providerDisabled },
    { key: "playground", view: "playground", icon: FlaskConical, title: t("Test in Playground", "Testar no Playground"),
      description: t("Send a test message before serving customers.", "Envie uma mensagem de teste antes de atender clientes."),
      done: steps.includes("playground"), unavailable: providerDisabled },
  ] as const;
  const available = items.filter(({ unavailable }) => !unavailable);
  const completed = available.filter(({ done }) => done).length;
  const finished = completed === available.length;
  return <section className="view-panel onboarding" aria-labelledby="onboarding-title">
    <div className="view-heading"><div>
      <h2 id="onboarding-title">{t("Set up your workspace", "Configure seu workspace")}</h2>
      <p>{finished ? t("Your workspace is ready to use.", "Seu workspace está pronto para uso.") :
        t("Pick a step or continue later from Settings.", "Escolha uma etapa ou retome depois em Configurações.")}</p></div>
      <button className="button secondary" type="button" disabled={busy || closing} onClick={hide} aria-busy={closing}>
        {closing && <LoaderCircle size={16} className="spin" aria-hidden="true" />}
        {closing ? t("Saving…", "Salvando…") : finished ? t("Finish setup", "Concluir configuração") : t("Continue later", "Continuar depois")}</button>
    </div>
    <div className="setup-progress">
      <progress max={available.length} value={completed} aria-label={t("Workspace setup progress", "Progresso da configuração")} />
      <span>{t(`${completed} of ${available.length} available steps complete`, `${completed} de ${available.length} etapas disponíveis concluídas`)}</span>
    </div>
    <ol className="setup-steps">{items.map(({ key, title, icon: Icon, description, done, view, unavailable }) => <li key={key}>
      <button type="button" disabled={busy || unavailable} onClick={() => navigate(view, key === "provider")}>
        <span className="setup-icon" data-complete={done && !unavailable}>{done && !unavailable ? <Check size={16} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}</span>
        <span><strong>{title}</strong><small>{unavailable ? t("Unavailable on this instance", "Indisponível nesta instância") : description}</small></span>
        {done && !unavailable && <span className="setup-complete">{t("Complete", "Concluída")}</span>}
      </button>
    </li>)}</ol>
  </section>;
}
