export const themeKey = "contextai.theme.v1";
export const preferences = ["dark", "light", "system"] as const;
export type ThemePreference = typeof preferences[number];

export const systemColorScheme = "(prefers-color-scheme: light)";
export const themeChanged = "contextai:theme-change";

export function parseTheme(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "system" ? value : "dark";
}

export function applyTheme(preference: ThemePreference) {
  const root = document.documentElement;
  const light = preference === "light" ||
    (preference === "system" && window.matchMedia(systemColorScheme).matches);
  root.dataset.theme = light ? "light" : "dark";
  root.dataset.themePreference = preference;
}

export function getTheme(): ThemePreference {
  return parseTheme(document.documentElement.dataset.themePreference);
}

export const themeBootstrap = `(() => {
  const root = document.documentElement;
  let saved;
  let language;
  try {
    saved = localStorage.getItem(${JSON.stringify(themeKey)});
    language = localStorage.getItem("contextai-language");
  } catch {}
  root.lang = language === "en" || language === "pt-BR" ? language :
    navigator.language.toLowerCase().startsWith("pt") ? "pt-BR" : "en";
  const preference = saved === "light" || saved === "system" ? saved : "dark";
  root.dataset.themePreference = preference;
  root.dataset.theme = preference === "light" || (preference === "system" &&
    matchMedia(${JSON.stringify(systemColorScheme)}).matches) ? "light" : "dark";
})();`;
