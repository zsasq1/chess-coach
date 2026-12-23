import Link from "next/link";
import { Icon } from "../icons";

const BUTTON = "grid size-11 place-items-center rounded-lg text-[1.25rem] text-muted hover:text-ink";

/** Шапка отчёта: слева крестик или стрелка назад, заголовок по центру, справа анализ и настройки. */
export function ReviewHeader({
  title, close, onBack, onAnalyse, onSettings,
}: {
  title: string;
  /** Крестик закрывает отчёт и ведёт к списку партий. */
  close?: boolean;
  onBack?: () => void;
  onAnalyse?: () => void;
  onSettings?: () => void;
}) {
  return (
    <header className="sticky top-[var(--safe-top)] z-20 grid h-[var(--topbar)] shrink-0 grid-cols-[5.5rem_1fr_5.5rem] items-center bg-ground/90 px-2 backdrop-blur-lg wide:static wide:mx-auto wide:h-18 wide:w-full wide:max-w-6xl wide:bg-transparent wide:px-8 wide:backdrop-blur-none">
      <span className="flex">
        {close && <Link href="/games" aria-label="Закрыть отчёт" className={BUTTON}><Icon name="close" className="animate-turn" /></Link>}
        {onBack && <button type="button" aria-label="Назад" className={BUTTON} onClick={onBack}><Icon name="arrow" /></button>}
      </span>
      <h1 key={title} className="animate-appear truncate [--from-y:0] text-center text-xl font-extrabold wide:text-3xl">{title}</h1>
      <span className="flex justify-end">
        {onAnalyse && <button type="button" aria-label="Анализ" title="Анализ" className={BUTTON} onClick={onAnalyse}><Icon name="analyse" /></button>}
        {onSettings && <button type="button" id="settings-button" aria-label="Настройки партии" title="Настройки партии" className={BUTTON} onClick={onSettings}><Icon name="gear" className="gear" /></button>}
      </span>
    </header>
  );
}
