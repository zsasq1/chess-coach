import type { Metadata, Viewport } from "next";
import { Golos_Text } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { returningScript } from "@/lib/game/returning";
import { screenScript } from "@/lib/screen";
import { asset, STATIC } from "@/lib/site";

const golos = Golos_Text({ variable: "--font-golos", subsets: ["cyrillic", "latin"] });

export const metadata: Metadata = {
  title: { default: "Мой шахматный тренер", template: "%s — Мой шахматный тренер" },
  description: "Партии с личным тренером, разбор ошибок, задачи, уроки и дебюты",
  robots: { index: false, follow: false },
  // С домашнего экрана телефона сайт открывается без панелей браузера.
  manifest: asset("/manifest.webmanifest"),
  appleWebApp: { capable: true, title: "Тренер", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#282725", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={golos.variable} suppressHydrationWarning>
      <head>
        {/* До первого кадра: на iPhone просим весь экран. */}
        <script dangerouslySetInnerHTML={{ __html: screenScript() }} />
        {/* Возвращающимся прячем форму, чтобы не мигал экран новой партии. */}
        {STATIC && <script dangerouslySetInnerHTML={{ __html: returningScript() }} />}
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
