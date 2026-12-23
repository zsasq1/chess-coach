"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { create } from "zustand";
import { Icon } from "./icons";
import { Overlay } from "./Overlay";
import { BOARD_IMAGE, PieceImage } from "./PieceImage";

/** У каждого раздела своя фигура. */
const SECTIONS = [
  { href: "/", label: "Играть", piece: "K" },
  { href: "/puzzles", label: "Задачи", piece: "N" },
  { href: "/lessons", label: "Уроки", piece: "B" },
  { href: "/openings", label: "Дебюты", piece: "P" },
  { href: "/games", label: "Партии", piece: "R" },
  { href: "/settings", label: "Настройки", piece: "Q" },
];

type MenuState = {
  open: boolean;
  /** Выбранный раздел: он выделен сразу, пока страница ещё загружается. */
  target: string | null;
  /** Есть, пока на экране идёт партия. */
  resign: (() => void) | null;
};
export const useMenu = create<MenuState>(() => ({ open: false, target: null, resign: null }));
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
      onClick={() => useMenu.setState({ open: true, target: null })}
    >
      <Bars />
    </button>
  );
}

const Bars = () => <span className="bars" aria-hidden="true"><i /><i /><i /></span>;

/** Меню раскрывается из левого верхнего угла поверх любой страницы телефона. */
export function Menu() {
  const path = usePathname();
  const { open, target, resign } = useMenu();
  const current = target ?? sectionOf(path);
  // Новая страница готова: меню складывается уже над ней.
  useEffect(close, [path]);

  return (
    <Overlay open={open} onClose={close} label="Разделы" id="menu" opener="menu-button">
      <span className="bloom" aria-hidden="true" />
      {/* Пустые места не ловят нажатия: они попадают на фон и закрывают меню. */}
      <div className="pointer-events-none relative flex h-full flex-col pt-[var(--safe-top)] pr-[env(safe-area-inset-right)] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] *:pointer-events-auto">
        <div className="pointer-events-none! flex h-[var(--topbar)] shrink-0 items-center px-2">
          <button type="button" aria-label="Закрыть" className="pointer-events-auto grid size-11 place-items-center rounded-lg" onClick={close}>
            <Bars />
          </button>
        </div>
        <Sections
          current={current}
          onPick={(href) => (clean(path) === href ? close() : useMenu.setState({ target: href }))}
          className="min-h-0 overscroll-contain px-4 [@media(height<28rem)]:overflow-y-auto [--row:clamp(3.25rem,(100dvh-15rem)/6,5rem)]"
        />
        {resign && (
          <div className="unfold mt-auto px-4 pt-3" style={{ "--i": 2 } as CSSProperties}>
            <Resign
              onResign={() => {
                close();
                resign();
              }}
            />
          </div>
        )}
      </div>
    </Overlay>
  );
}

/** Разделы стоят на крайней вертикали доски. Белая фигура — где ты сейчас. */
export function Sections({ current, onPick, className = "", cascade = false }: { current?: string; onPick?: (href: string) => void; className?: string; cascade?: boolean }) {
  return (
    <nav aria-label="Разделы" className={className}>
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
                  <PieceImage piece={(here ? "w" : "b") + piece} />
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

/** «Сдаться» с подтверждением. */
export function Resign({ onResign }: { onResign: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn w-full" onClick={() => setAsking(true)}><Icon name="flag" /> Сдаться</button>;
  }
  return (
    <div className="rounded-lg bg-ground p-3">
      <p className="mb-2 font-semibold">Закончить партию и сдаться?</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn bg-alarm text-[#2a0a05]" onClick={onResign}>Сдаться</button>
        <button type="button" className="btn" onClick={() => setAsking(false)}>Отмена</button>
      </div>
    </div>
  );
}
