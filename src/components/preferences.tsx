import { useSyncExternalStore } from "react";
import { useLanguage } from "./language";
import { ThemePicker } from "./theme";

const key = "contextai.preferences.v1";
const changed = "contextai:preferences-change";
const defaults = { compact: false, contextOpen: false, enterSends: true, sort: "recent" } as const;
type Preferences = { compact: boolean; contextOpen: boolean; enterSends: boolean; sort: "recent" | "oldest" };
let volatile: string | null = null;

function snapshot() {
  try { return volatile ?? localStorage.getItem(key) ?? ""; }
  catch { return volatile ?? ""; }
}
function subscribe(update: () => void) {
  window.addEventListener(changed, update);
  window.addEventListener("storage", update);
  return () => { window.removeEventListener(changed, update); window.removeEventListener("storage", update); };
}
export function usePreferences(): Preferences {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "");
  try {
    const values = JSON.parse(raw) ?? {};
    return {
      compact: values.compact === true,
      contextOpen: values.contextOpen === true,
      enterSends: values.enterSends !== false,
      sort: values.sort === "oldest" ? "oldest" : "recent",
    };
  } catch { return defaults; }
}
function writePreferences(values: Preferences) {
  const raw = JSON.stringify(values);
  volatile = null;
  try { localStorage.setItem(key, raw); }
  catch { volatile = raw; }
  window.dispatchEvent(new Event(changed));
}

export function PreferencesView({ section = "all" }: { section?: "all" | "appearance" | "support" } = {}) {
  const preferences = usePreferences();
  const { t } = useLanguage();
  return <div className={section === "all" ? "preferences-layout" : "settings-single"}>
    {section !== "support" && <ThemePicker />}
    {section !== "appearance" && <section className="view-panel" aria-labelledby="inbox-preferences">
      <div className="view-heading"><div><h2 id="inbox-preferences">{t("Support experience", "Experiência de atendimento")}</h2>
        <p>{t("Choose how the inbox opens and how you send replies.", "Escolha como o Inbox abre e como você envia respostas.")}</p></div></div>
      <div className="preference-rows">
        <label><span>{t("Display density", "Densidade de exibição")}</span>
          <select value={preferences.compact ? "compact" : "comfortable"} onChange={(event) =>
            writePreferences({ ...preferences, compact: event.target.value === "compact" })}>
            <option value="comfortable">{t("Comfortable", "Confortável")}</option><option value="compact">{t("Compact", "Compacta")}</option>
          </select></label>
        <label><span>{t("Customer panel open by default", "Painel do cliente aberto por padrão")}</span>
          <input type="checkbox" checked={preferences.contextOpen} onChange={(event) =>
            writePreferences({ ...preferences, contextOpen: event.target.checked })} /></label>
        <label><span>{t("Send messages with Enter", "Enviar mensagens com Enter")}</span>
          <input type="checkbox" checked={preferences.enterSends} onChange={(event) =>
            writePreferences({ ...preferences, enterSends: event.target.checked })} /></label>
        <label><span>{t("Default queue order", "Ordenação padrão da fila")}</span>
          <select value={preferences.sort} onChange={(event) =>
            writePreferences({ ...preferences, sort: event.target.value === "oldest" ? "oldest" : "recent" })}>
            <option value="recent">{t("Most recent", "Mais recentes")}</option><option value="oldest">{t("Oldest", "Mais antigas")}</option>
          </select></label>
      </div>
    </section>}
  </div>;
}
