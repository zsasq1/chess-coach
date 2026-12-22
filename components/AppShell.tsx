"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useSettings } from "@/lib/game/settings";
import { useLook } from "@/lib/look";
import { useVoice } from "@/lib/voice/neural";
import { Icon, type IconName } from "./icons";

export const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Играть", icon: "play" },
  { href: "/puzzles", label: "Задачи", icon: "puzzle" },
  { href: "/lessons", label: "Уроки", icon: "lesson" },
  { href: "/openings", label: "Дебюты", icon: "opening" },
  { href: "/games", label: "Партии", icon: "games" },
  { href: "/settings", label: "Настройки", icon: "settings" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const load = useSettings((state) => state.load);
  const loadLook = useLook((state) => state.load);
  const loadVoice = useVoice((state) => state.load);
  const bare = path === "/login";

  useEffect(() => {
    if (bare) return;
    void load();
    void loadLook();
    void loadVoice();
    // После перезагрузки партия продолжается без кнопки «Начать»: звук разрешит любое нажатие.
    const unlock = () => useSettings.getState().voice && useVoice.getState().voice && useVoice.getState().unlock();
    addEventListener("click", unlock);
    return () => removeEventListener("click", unlock);
  }, [bare, load, loadLook, loadVoice]);

  if (bare) return <>{children}</>;
  const active = (href: string) =>
    href === "/" ? path === "/" : path.startsWith(href) || (href === "/games" && path.startsWith("/review"));

  return (
    <div className="wide:grid wide:grid-cols-[11.5rem_minmax(0,1fr)]">
      <nav
        aria-label="Разделы"
        data-tabs
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel px-1 pb-[env(safe-area-inset-bottom)] wide:sticky wide:top-[var(--safe-top)] wide:h-[var(--screen)] wide:border-t-0 wide:px-0 wide:pb-0"
      >
        <ul className="grid grid-cols-6 wide:flex wide:flex-col wide:gap-1 wide:p-3">
          {NAV.map(({ href, label, icon }) => (
            <li key={href}>
              <Link
                href={href}
                aria-current={active(href) ? "page" : undefined}
                className="flex h-[3.75rem] flex-col items-center justify-center gap-0.5 rounded-lg text-[0.625rem] font-medium tracking-tight text-muted hover:text-ink aria-[current=page]:text-go wide:h-11 wide:flex-row wide:justify-start wide:gap-3 wide:px-3 wide:text-base wide:tracking-normal wide:aria-[current=page]:bg-raised wide:aria-[current=page]:text-ink"
              >
                <Icon name={icon} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="min-w-0 pb-[var(--tabbar)] wide:pb-0">{children}</main>
    </div>
  );
}
