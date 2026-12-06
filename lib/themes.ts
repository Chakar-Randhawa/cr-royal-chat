export const THEME_STORAGE_KEY = "cr-royal-theme";

export const THEMES = ["amoled_dark", "cyberpunk", "clean_white"] as const;

export type ThemeName = (typeof THEMES)[number];

export const DEFAULT_THEME: ThemeName = "amoled_dark";

export function isThemeName(value: string | null | undefined): value is ThemeName {
  return !!value && (THEMES as readonly string[]).includes(value);
}

export const THEME_META: Record<
  ThemeName,
  { label: string; description: string }
> = {
  amoled_dark: {
    label: "AMOLED Dark",
    description: "True black, battery-friendly, high contrast.",
  },
  cyberpunk: {
    label: "Cyberpunk",
    description: "Neon magenta and cyan on deep violet.",
  },
  clean_white: {
    label: "Clean White",
    description: "Minimal, bright, distraction-free.",
  },
};
