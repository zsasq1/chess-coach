import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { MenuButton } from "./Menu";

/** Страница с шапкой. fit — экран тренировки: на телефоне он без полей, доска во всю ширину. */
export function PageBody({
  title, back, children, aside, fit = false,
}: {
  title: string;
  back?: { href: string; label: string };
  children: ReactNode;
  aside?: ReactNode;
  fit?: boolean;
}) {
  return (
    <div className="mx-auto max-w-6xl wide:px-8 wide:py-7">
      <header className="sticky top-[var(--safe-top)] z-20 flex h-[var(--topbar)] items-center gap-1 bg-ground/80 px-2 backdrop-blur-md wide:static wide:mb-5 wide:h-auto wide:flex-wrap wide:items-baseline wide:gap-x-4 wide:bg-transparent wide:px-0 wide:backdrop-blur-none">
        <MenuButton />
        {back && (
          <Link href={back.href} aria-label={back.label} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:text-ink wide:-ml-1 wide:flex wide:w-full wide:items-center wide:gap-1">
            <Icon name="back" /> <span className="hidden wide:inline">{back.label}</span>
          </Link>
        )}
        <h1 className="min-w-0 truncate text-lg font-bold wide:text-4xl wide:font-extrabold">{title}</h1>
        {aside && <div className="ml-auto shrink-0 pr-2 text-sm wide:pr-0 wide:text-base">{aside}</div>}
      </header>
      <div className={fit ? "" : "p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:p-0"}>{children}</div>
    </div>
  );
}

export const Loading = () => <p className="text-muted" role="status">Загружаю…</p>;

export function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="max-w-xl rounded-lg bg-alarm/20 p-4">
      <p>{text}</p>
      {onRetry && <button type="button" className="btn mt-3" onClick={onRetry}>Попробовать снова</button>}
    </div>
  );
}
