import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyTheme, getTheme, parseTheme, preferences, systemColorScheme, themeChanged, themeKey, type ThemePreference } from "@/lib/theme";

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
  dark: { label: "Dark", icon: Moon },
  light: { label: "Light", icon: Sun },
  system: { label: "System", icon: Monitor },
};

export function ThemePicker() {
  const preference = useSyncExternalStore(subscribe, getTheme, () => "dark");
  return <section className="view-panel appearance" aria-labelledby="appearance-heading">
    <div className="view-heading"><div><h2 id="appearance-heading">Appearance</h2>
      <p>Choose a theme for this browser.</p></div></div>
    <fieldset className="theme-options">
      <legend className="sr-only">Theme</legend>
      {preferences.map((value) => {
        const { label, icon: Icon } = options[value];
        return <label key={value} className="theme-option" data-choice={value}>
          <input type="radio" className="sr-only" name="theme" value={value} checked={preference === value}
            onChange={() => changeTheme(value)} />
          <span className="theme-preview" aria-hidden="true"><span className="theme-preview-rail" />
            <span className="theme-preview-body"><i /><i /><i /></span>
          </span>
          <span className="theme-label"><Icon size={15} aria-hidden="true" />{label}<span aria-hidden="true" className="radio-mark" /></span>
        </label>;
      })}
    </fieldset>
  </section>;
}
