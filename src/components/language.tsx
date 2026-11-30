import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";

type Locale = "en" | "pt-BR";
const key = "contextai-language";
const change = "contextai-language-change";
const LanguageContext = createContext<Locale>("en");

function getLanguage(): Locale {
  try {
    const stored = localStorage.getItem(key);
    if (stored === "en" || stored === "pt-BR") return stored;
  } catch { /* Use the browser preference when browser storage is unavailable. */ }
  return navigator.language.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

function subscribe(update: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === key || event.key === null) update(); };
  window.addEventListener(change, update);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(change, update);
    window.removeEventListener("storage", onStorage);
  };
}

let tabPreference: Locale | undefined;
export function selectLanguage(locale: Locale) {
  tabPreference = undefined;
  try { localStorage.setItem(key, locale); }
  catch { tabPreference = locale; }
  window.dispatchEvent(new Event(change));
}

function readLanguage() { return tabPreference ?? getLanguage(); }

export function LanguageProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, readLanguage, () => "en" as const);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  return <LanguageContext.Provider value={locale}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const locale = useContext(LanguageContext);
  return { locale, t: (english: string, portuguese: string) => locale === "pt-BR" ? portuguese : english };
}
