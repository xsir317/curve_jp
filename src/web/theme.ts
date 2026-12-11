export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "curve-theme";

export const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

type ThemeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function normalizeThemePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function defaultStorage(): ThemeStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readThemePreference(storage: ThemeStorage | null = defaultStorage()): ThemePreference {
  if (!storage) return "system";
  try {
    return normalizeThemePreference(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function applyThemePreference(
  preference: ThemePreference,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): void {
  if (!root) return;
  if (preference === "system") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = preference;
  }
}

export function saveThemePreference(
  preference: ThemePreference,
  storage: ThemeStorage | null = defaultStorage(),
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): ThemePreference {
  const normalized = normalizeThemePreference(preference);
  applyThemePreference(normalized, root);
  if (storage) {
    try {
      if (normalized === "system") storage.removeItem(THEME_STORAGE_KEY);
      else storage.setItem(THEME_STORAGE_KEY, normalized);
    } catch {
      // Storage can be unavailable in restricted webviews; keep the active session theme.
    }
  }
  return normalized;
}

export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;}}catch(e){}})();`;
