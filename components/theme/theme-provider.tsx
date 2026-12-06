"use client";

import * as React from "react";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  isThemeName,
  type ThemeName,
} from "@/lib/themes";
import { broadcastTabSync, subscribeTabSync } from "@/lib/tab-sync";

interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

function applyThemeToDocument(theme: ThemeName) {
  document.documentElement.setAttribute("data-theme", theme);
}

/**
 * Best-effort sync to the user's profile so the theme follows them
 * across devices. Silently no-ops when the user isn't authenticated
 * (e.g. on /login or /register) — theme still works locally via
 * localStorage regardless.
 */
function syncThemeToServer(theme: ThemeName) {
  fetch("/api/profile/update-theme", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ theme }),
    keepalive: true,
  }).catch(() => {
    // Best-effort only — localStorage is already the source of truth
    // for this device, so a failed sync here is not user-visible.
  });
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<ThemeName>(DEFAULT_THEME);

  // Reconcile with localStorage once on mount. The inline anti-flash
  // script in app/layout.tsx has already painted the correct theme
  // before hydration — this just brings React state in line with it.
  React.useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeName(stored) && stored !== theme) {
      setThemeState(stored);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cross-tab sync: when another open tab changes the theme, apply it
  // here directly (DOM + localStorage + state) without re-fetching
  // from the server or re-broadcasting — this listener only consumes,
  // it never re-emits, which is what prevents an echo loop between tabs.
  React.useEffect(() => {
    return subscribeTabSync((event) => {
      if (event.type !== "theme-change") return;
      if (!isThemeName(event.theme)) return;
      setThemeState(event.theme);
      applyThemeToDocument(event.theme);
      window.localStorage.setItem(THEME_STORAGE_KEY, event.theme);
    });
  }, []);

  const setTheme = React.useCallback((next: ThemeName) => {
    setThemeState(next);
    applyThemeToDocument(next);
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    syncThemeToServer(next);
    broadcastTabSync({ type: "theme-change", theme: next });
  }, []);

  const value = React.useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useThemeContext(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useThemeContext must be used within a ThemeProvider");
  }
  return ctx;
}
