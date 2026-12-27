"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { hasAccount, useFriendsMark } from "@/lib/friends/account";
import { useSettings } from "@/lib/game/settings";
import { useLook } from "@/lib/look";
import { useVoice } from "@/lib/voice/neural";
import { Menu, Sections, sectionOf } from "./Menu";

/**
 * Соединение с друзьями и плашки о вызовах. Отдельный файл: у кого нет ника, тот его не загружает.
 * Не скачался — сайт работает без друзей: из-за них не должна пропасть партия с тренером.
 */
const loadFriends = () => import("./friends/FriendsLive");
const FriendsLive = dynamic(() => loadFriends().catch(() => ({ default: () => null })), { ssr: false });
/** Сначала открывается сама страница. */
const FRIENDS_AFTER_MS = 1000;
const FRIENDS_AGAIN_MS = 10_000;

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

  const friends = useFriendsMark((state) => state.on);
  useEffect(() => {
    if (bare || !hasAccount()) return;
    let timer: ReturnType<typeof setTimeout>;
    const start = () => loadFriends().then(() => useFriendsMark.setState({ on: true }), () => { timer = setTimeout(start, FRIENDS_AGAIN_MS); });
    timer = setTimeout(start, FRIENDS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [bare]);

  if (bare) return <>{children}</>;

  return (
    <div className="wide:grid wide:grid-cols-[13rem_minmax(0,1fr)]">
      {/* На компьютере разделы всегда слева, на телефоне они в меню. */}
      <Sections cascade current={sectionOf(path)} className="sticky top-0 hidden h-screen bg-panel p-4 [--row:3.5rem] wide:block" />
      <main className="min-w-0">{children}</main>
      <Menu />
      {friends && <FriendsLive />}
    </div>
  );
}
