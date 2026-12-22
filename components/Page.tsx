import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./icons";

export function PageBody({
  title, back, children, aside,
}: {
  title: string;
  back?: { href: string; label: string };
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-6xl p-4 wide:px-8 wide:py-7">
      {back && (
        <Link href={back.href} className="mb-2 -ml-1 inline-flex min-h-9 items-center gap-1 text-muted hover:text-ink">
          <Icon name="back" /> {back.label}
        </Link>
      )}
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-3xl font-extrabold wide:text-4xl">{title}</h1>
        {aside}
      </div>
      {children}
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
