import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { DEFAULT_THEME, THEME_STORAGE_KEY } from "@/lib/themes";
import { PwaRegistry } from "@/components/pwa-registry";

export const metadata: Metadata = {
  title: "CR Royal Chat",
  description: "Premium, privacy-first messaging.",
  manifest: "/manifest.webmanifest",
  applicationName: "CR Royal Chat",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Royal Chat",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

// Runs before hydration so the correct theme paints on first frame —
// without this, every load would flash AMOLED Dark before switching
// to the user's actual saved theme.
const ANTI_FLASH_SCRIPT = `
(function () {
  try {
    var stored = window.localStorage.getItem("${THEME_STORAGE_KEY}");
    var theme = stored || "${DEFAULT_THEME}";
    document.documentElement.setAttribute("data-theme", theme);
  } catch (e) {
    document.documentElement.setAttribute("data-theme", "${DEFAULT_THEME}");
  }
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: ANTI_FLASH_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>{children}</ThemeProvider>
        <PwaRegistry />
      </body>
    </html>
  );
}
