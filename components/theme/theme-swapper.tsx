"use client";

import { Check, Moon, Palette, Sun, Zap } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/hooks/use-theme";
import { THEME_META, THEMES, type ThemeName } from "@/lib/themes";
import { cn } from "@/lib/utils";

const THEME_ICONS: Record<ThemeName, React.ComponentType<{ className?: string }>> = {
  amoled_dark: Moon,
  cyberpunk: Zap,
  clean_white: Sun,
};

export function ThemeSwapper() {
  const { theme, setTheme } = useTheme();
  const ActiveIcon = THEME_ICONS[theme];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          aria-label="Change theme"
        >
          <ActiveIcon className="h-4 w-4" />
          <span className="hidden sm:inline">{THEME_META[theme].label}</span>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5" />
          Appearance
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {THEMES.map((name) => {
          const Icon = THEME_ICONS[name];
          const isActive = name === theme;

          return (
            <DropdownMenuItem
              key={name}
              onSelect={() => setTheme(name)}
              className={cn(
                "flex items-start gap-3",
                isActive && "bg-secondary"
              )}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <div className="text-sm font-medium">{THEME_META[name].label}</div>
                <div className="text-xs text-muted-foreground">
                  {THEME_META[name].description}
                </div>
              </div>
              {isActive && (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
