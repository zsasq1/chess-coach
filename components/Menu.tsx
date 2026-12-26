"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type CSSProperties } from "react";
import { create } from "zustand";
import { asset } from "@/lib/site";
import { keepImages } from "./keepImages";
import { Overlay } from "./Overlay";
import { BOARD_IMAGE, PieceImage } from "./PieceImage";
import { preloadPieces } from "./preloadBoard";

/** У каждого раздела своя фигура, у ботов — голова робота. */
const SECTIONS = [
  { href: "/", label: "Играть", piece: "K" },
  { href: "/bots", label: "Боты", piece: null },
  { href: "/puzzles", label: "Задачи", piece: "N" },
  { href: "/lessons", label: "Уроки", piece: "B" },
  { href: "/openings", label: "Дебюты", piece: "P" },
  { href: "/games", label: "Партии", piece: "R" },
  { href: "/settings", label: "Настройки", piece: "Q" },
];

/** Стальной робот — ты здесь, бронзовый — нет. */
const robot = (here: boolean) => `/bots/${here ? "w" : "b"}-menu.webp`;

const bots = () => import("./bots/preloadBots");
/** Меню открыли: у выбранного раздела фигура сменит цвет сразу, а «Боты» откроются без ожидания. */
function warm(): void {
  void preloadPieces();
  bots().then(({ preloadBots }) => preloadBots(), () => undefined);
}

/** Сначала загружается открытая страница, потом остальные разделы. */
const PREFETCH_AFTER_MS = 1500;

type MenuState = {
  open: boolean;
  /** Выбранный раздел: он выделен сразу, пока страница ещё загружается. */
  target: string | null;
};
export const useMenu = create<MenuState>(() => ({ open: false, target: null }));
const close = () => useMenu.setState({ open: false });

const clean = (path: string) => path.replace(/(.)\/$/, "$1");
/** Раздел, к которому относится адрес. Разбор открывается из партий. */
export const sectionOf = (path: string) =>
  path.startsWith("/review") ? "/games" : SECTIONS.findLast(({ href }) => clean(path) === href || path.startsWith(`${href}/`))?.href;

/** Кнопка «три чёрточки» слева вверху. Открывает разделы сайта. */
export function MenuButton() {
  const open = useMenu((state) => state.open);
  return (
    <button
      type="button"
      id="menu-button"
      aria-label="Разделы"
      aria-haspopup="dialog"
      aria-expanded={open}
      className="grid size-11 shrink-0 place-items-center rounded-lg wide:hidden"
      onClick={() => {
        useMenu.setState({ open: true, target: null });
        warm();
      }}
    >
      <Bars />
    </button>
  );
}

const Bars = () => <span className="bars" aria-hidden="true"><i /><i /><i /></span>;

/** Меню раскрывается из левого верхнего угла поверх любой страницы телефона. */
export function Menu() {
  const path = usePathname();
  const { open, target } = useMenu();
  const current = target ?? sectionOf(path);
  // Новая страница готова: меню складывается уже над ней.
  useEffect(close, [path]);

  // Разделы загружаем заранее. Иначе они начали бы загружаться, только когда открыто меню, и оно ждало бы их после нажатия.
  const router = useRouter();
  useEffect(() => {
    const load = () => {
      for (const { href } of SECTIONS) router.prefetch(href);
      bots().then(({ keepPortraits }) => keepPortraits(), () => undefined);
    };
    const timer = setTimeout(load, PREFETCH_AFTER_MS);
    // Сайт долго лежал свёрнутым: загруженное могло устареть.
    const back = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [router]);

  return (
    <Overlay open={open} onClose={close} label="Разделы" id="menu" opener="menu-button">
      <span className="bloom" aria-hidden="true" />
      {/* Пустые места не ловят нажатия: они попадают на фон и закрывают меню. */}
      <div className="pointer-events-none relative flex h-full flex-col pt-[var(--safe-top)] pr-[env(safe-area-inset-right)] pb-[max(1rem,var(--safe-bottom))] pl-[env(safe-area-inset-left)] *:pointer-events-auto">
        <div className="pointer-events-none! flex h-[var(--topbar)] shrink-0 items-center px-2">
          <button type="button" aria-label="Закрыть" className="pointer-events-auto grid size-11 place-items-center rounded-lg" onClick={close}>
            <Bars />
          </button>
        </div>
        <Sections
          current={current}
          onPick={(href) => (clean(path) === href ? close() : useMenu.setState({ target: href }))}
          className="min-h-0 overscroll-contain px-4 [@media(height<28rem)]:overflow-y-auto [--row:clamp(3.25rem,(100dvh-15rem)/7,5rem)]"
        />
      </div>
    </Overlay>
  );
}

/** Разделы стоят на крайней вертикали доски. Белая фигура — где ты сейчас. */
export function Sections({ current, onPick, className = "", cascade = false }: { current?: string; onPick?: (href: string) => void; className?: string; cascade?: boolean }) {
  useEffect(() => keepImages([robot(true), robot(false)]), []);
  return (
    <nav aria-label="Разделы" className={className} onPointerEnter={warm}>
      <ul className={cascade ? "cascade" : ""}>
        {SECTIONS.map(({ href, label, piece }, i) => {
          const here = href === current;
          return (
            <li key={href} className="unfold" style={{ "--i": i } as CSSProperties}>
              <Link
                href={href}
                aria-current={here ? "page" : undefined}
                onNavigate={() => onPick?.(href)}
                className="group flex h-[var(--row)] items-center gap-4 text-2xl font-bold wide:gap-3.5 wide:text-lg"
              >
                <span
                  className="relative size-[var(--row)] shrink-0 bg-[length:800%_800%] group-aria-[current]:shadow-[inset_0_0_0_0.1875rem_var(--color-go)]"
                  style={{ backgroundImage: BOARD_IMAGE, backgroundPosition: `0 ${(i * 100) / 7}%` }}
                >
                  {piece ? (
                    <PieceImage piece={(here ? "w" : "b") + piece} />
                  ) : (
                    <span aria-hidden="true" className="block size-full bg-contain" style={{ backgroundImage: `url(${asset(robot(here))})` }} />
                  )}
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
