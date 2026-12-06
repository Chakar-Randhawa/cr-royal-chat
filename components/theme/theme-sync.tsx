"use client";

import { useEffect } from "react";
import { useTheme } from "@/hooks/use-theme";
import { isThemeName } from "@/lib/themes";

/**
 * Renders nothing. Reconciles the locally active theme with the
 * theme stored on the user's profile — useful when they've switched
 * devices since their last visit. Local always wins on a device where
 * they've deliberately just changed it (setTheme already pushed that
 * choice to the server), this only matters on a *fresh* session.
 */
export function ThemeSync({ serverTheme }: { serverTheme: string }) {
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    if (isThemeName(serverTheme) && serverTheme !== theme) {
      setTheme(serverTheme);
    }
    // Only reconcile once per mount — deliberate, not a continuous sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
