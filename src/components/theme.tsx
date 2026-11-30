import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyTheme, getTheme, parseTheme, preferences, systemColorScheme, themeChanged, themeKey, type ThemePreference } from "@/lib/theme";
import { selectLanguage, useLanguage } from "./language";

export function useThemeEnvironment() {
  useEffect(() => {
    const system = window.matchMedia(systemColorScheme);
    const onSystem = () => { if (getTheme() === "system") applyTheme("system"); };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== themeKey && event.key !== null) return;
      applyTheme(parseTheme(event.newValue));
      window.dispatchEvent(new Event(themeChanged));
    };
    system.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    onSystem();
    return () => {
      system.removeEventListener("change", onSystem);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
}

function subscribe(update: () => void) {
  window.addEventListener(themeChanged, update);
  return () => window.removeEventListener(themeChanged, update);
}

function changeTheme(value: ThemePreference) {
  try { localStorage.setItem(themeKey, value); } catch { /* Apply for the current tab without storage. */ }
  applyTheme(value);
  window.dispatchEvent(new Event(themeChanged));
}

const options = {
  dark: { label: "Dark", pt: "Escuro", icon: Moon },
  light: { label: "Light", pt: "Claro", icon: Sun },
  system: { label: "System", pt: "Sistema", icon: Monitor },
};

export function ThemePicker() {
  const preference = useSyncExternalStore(subscribe, getTheme, () => "dark");
  const { locale, t } = useLanguage();
  return <section className="view-panel appearance" aria-labelledby="appearance-heading">
    <div className="view-heading"><div><h2 id="appearance-heading">{t("Appearance", "Aparência")}</h2>
      <p>{t("Choose a theme for this browser.", "Escolha um tema para este navegador.")}</p></div></div>
    <fieldset className="theme-options">
      <legend className="sr-only">{t("Theme", "Tema")}</legend>
      {preferences.map((value) => {
        const { label, pt, icon: Icon } = options[value];
        return <label key={value} className="theme-option" data-choice={value}>
          <input type="radio" className="sr-only" name="theme" value={value} checked={preference === value}
            onChange={() => changeTheme(value)} />
          <span className="theme-preview" aria-hidden="true"><span className="theme-preview-rail" />
            <span className="theme-preview-body"><i /><i /><i /></span>
          </span>
          <span className="theme-label"><Icon size={15} aria-hidden="true" />{t(label, pt)}<span aria-hidden="true" className="radio-mark" /></span>
        </label>;
      })}
    </fieldset>
    <div className="language-settings">
      <label htmlFor="interface-language">{t("Interface language", "Idioma da interface")}</label>
      <select id="interface-language" value={locale} onChange={(event) => selectLanguage(event.target.value === "pt-BR" ? "pt-BR" : "en")}>
        <option value="en" lang="en">English</option>
        <option value="pt-BR" lang="pt-BR">Português (Brasil)</option>
      </select>
    </div>
  </section>;
}
