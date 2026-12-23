import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./icons";
import { MenuButton } from "./Menu";

/** Шапка экрана партии на телефоне. */
export function TopBar({ children }: { children: ReactNode }) {
  return <div className="flex h-[var(--topbar)] shrink-0 items-center gap-1 px-2 wide:hidden"><MenuButton />{children}</div>;
}

const BACK =
  "grid shrink-0 max-wide:-mx-1 max-wide:size-11 wide:h-9 place-items-center rounded-lg text-muted hover:text-ink wide:-ml-1 wide:flex wide:w-full wide:items-center wide:gap-1";

/** Страница с шапкой. fit — экран тренировки: на телефоне он без полей, доска во всю ширину. */
export function PageBody({
  title, back, children, aside, fit = false,
}: {
  title: string;
  /** Адрес или действие, если возвращаемся на этой же странице. */
  back?: { label: string } & ({ href: string } | { onClick: () => void });
  children: ReactNode;
  aside?: ReactNode;
  fit?: boolean;
}) {
  const arrow = back && <><Icon name="back" /> <span className="hidden wide:inline">{back.label}</span></>;
  return (
    <div className="mx-auto max-w-6xl wide:px-8 wide:py-7">
      <header className="sticky top-[var(--safe-top)] z-20 flex h-[var(--topbar)] items-center gap-1 bg-ground/80 px-2 backdrop-blur-md wide:static wide:mb-5 wide:h-auto wide:flex-wrap wide:items-baseline wide:gap-x-4 wide:bg-transparent wide:px-0 wide:backdrop-blur-none">
        <MenuButton />
        {back &&
          ("href" in back ? (
            <Link href={back.href} aria-label={back.label} className={BACK}>{arrow}</Link>
          ) : (
            <button type="button" onClick={back.onClick} aria-label={back.label} className={BACK}>{arrow}</button>
          ))}
        <h1 className="min-w-0 animate-appear truncate [--from-x:-1.25rem] [--from-y:0] text-lg font-bold wide:text-4xl wide:font-extrabold">{title}</h1>
        {/* Заголовок важнее: приписке достаётся оставшееся место. */}
        {aside && <div className="min-w-0 flex-1 animate-appear truncate [--from-y:0] px-2 text-right text-sm wide:ml-auto wide:flex-none wide:px-0 wide:text-base">{aside}</div>}
      </header>
      {/* Обычная страница появляется каскадом: его задают списки внутри. Экран с доской просто проявляется. */}
      <div className={`${fit ? "animate-appear filter-none! [--from-y:0]" : "p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:p-0"}`}>{children}</div>
    </div>
  );
}

/** Появляется не сразу: быстрая загрузка не должна мигать словом. */
export const Loading = () => (
  <p className="animate-appear text-muted" role="status" style={{ "--i": 10 } as CSSProperties}>Загружаю…</p>
);

export function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="max-w-xl animate-appear rounded-lg bg-alarm/20 p-4">
      <p>{text}</p>
      {onRetry && <button type="button" className="btn mt-3" onClick={onRetry}>Попробовать снова</button>}
    </div>
  );
}
