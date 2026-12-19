import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "@fontsource/roboto/900.css";
import "@fontsource/roboto-mono/400.css";
import "@fontsource/roboto-mono/500.css";
import "./globals.css";
import { ToastProvider } from "@/components/overlays";
import { buildHeadScript, headConfigFromEnv } from "@/lib/head-script";
import { APP_DESCRIPTION, APP_TITLE } from "@/lib/types";

export const metadata: Metadata = {
  title: { default: APP_TITLE, template: "%s · Risk" },
  description: APP_DESCRIPTION,
  applicationName: "Risk",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Risk", statusBarStyle: "black-translucent" },
  openGraph: { title: APP_TITLE, description: APP_DESCRIPTION, siteName: "Risk", type: "website" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0f0f0d" },
    { media: "(prefers-color-scheme: light)", color: "#f5f4ef" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // Legacy-domain redirect, host allowlist, theme and favicon injection.
  // It runs before anything else on the page; see src/lib/head-script.ts.
  const headScript = buildHeadScript(headConfigFromEnv());
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript }} />
      </head>
      <body className="min-h-dvh antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
