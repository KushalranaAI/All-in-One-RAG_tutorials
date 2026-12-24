import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import "./design/base.css";
// rehype-katex renders with its own KaTeX copy; its stylesheet must match that copy or sub/superscripts lose their size
// If this path stops resolving, npm has merged the two copies: go back to "katex/dist/katex.min.css".
import "../node_modules/rehype-katex/node_modules/katex/dist/katex.min.css";
import "highlight.js/styles/github-dark-dimmed.css";
import "./design/lantern.css"; // last: the shared Kuna Learn skin
import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import AppShell from "@/components/AppShell";
import { PATH, PRODUCT } from "@/lib/brand";
import { getNav } from "@/lib/navdata";
import { THEME_SCRIPT } from "@/lib/theme-script";

export const metadata: Metadata = {
  title: { default: `${PRODUCT} · ${PATH}`, template: `%s · ${PRODUCT} ${PATH}` },
  description: "Learn Retrieval-Augmented Generation in 30 days, from your first embedding to multi-agent systems on MCP, then build 15 projects. A Kuna Learn path.",
  authors: [{ name: "Kushal Rana", url: "https://kushalranaai.github.io/" }],
  creator: "Kushal Rana",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0a0c10" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0c10" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The local app reads lessons from disk on every request, so edits show up without rebuilding.
  // The static GitHub Pages export (STATIC_EXPORT=1) is rendered once at build time instead.
  if (process.env.STATIC_EXPORT !== "1") await connection();
  const nav = getNav();
  return (
    // suppressHydrationWarning: the inline script sets data-theme before React hydrates
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      {/* suppressHydrationWarning: browser extensions (Grammarly, ColorZilla ...) add attributes to <body> before React loads */}
      <body suppressHydrationWarning>
        <AppShell nav={nav}>{children}</AppShell>
      </body>
    </html>
  );
}
