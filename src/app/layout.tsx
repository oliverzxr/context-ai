import type { Metadata } from "next";
import "@fontsource-variable/inter";
import { themeBootstrap } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "ContextAI | Support workspace",
  description: "Manage support conversations, inspect cited evidence, and step in when a reply needs a human.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="dark" data-theme-preference="dark" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head>
    <body>{children}</body>
  </html>;
}
