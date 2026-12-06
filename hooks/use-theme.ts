"use client";

import { useThemeContext } from "@/components/theme/theme-provider";
import type { ThemeName } from "@/lib/themes";

/**
 * Reads and sets the active theme. Wraps the ThemeProvider context so
 * consumers don't need to know the provider exists as a separate
 * module — `const { theme, setTheme } = useTheme()`.
 */
export function useTheme(): { theme: ThemeName; setTheme: (theme: ThemeName) => void } {
  return useThemeContext();
}
