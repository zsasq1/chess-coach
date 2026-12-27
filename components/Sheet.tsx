import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Overlay } from "./Overlay";

/** Окно с крестиком и заголовком: на телефоне выезжает снизу почти во весь экран, на компьютере стоит посередине. */
export function Sheet({
  open, onClose, title, id, opener, footer, children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  id: string;
  /** id кнопки, на которую вернётся фокус. */
  opener: string;
  /** Кнопки внизу окна: видны всегда, сколько бы ни прокрутили. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Overlay open={open} onClose={onClose} label={title} id={id} opener={opener} anywhere>
      <div className="sheet absolute inset-x-0 bottom-0 flex h-[calc(100dvh-var(--safe-top)-0.75rem)] flex-col rounded-t-2xl bg-ground shadow-[0_6rem_0_var(--color-ground)] wide:inset-0 wide:m-auto wide:h-fit wide:max-h-[calc(100dvh-4rem)] wide:w-[34rem] wide:rounded-2xl wide:shadow-2xl">
        <header className="grid h-15 shrink-0 grid-cols-[2.75rem_1fr_2.75rem] items-center border-b border-line/60 px-3">
          <button type="button" aria-label="Закрыть" className="grid size-11 place-items-center rounded-lg text-muted hover:text-ink" onClick={onClose}>
            <Icon name="close" className="animate-turn" />
          </button>
          <h2 className="truncate text-center text-lg font-bold">{title}</h2>
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${footer ? "" : "pb-[var(--safe-bottom)]"}`}>{children}</div>
        {footer && <footer className="shrink-0 border-t border-line/60 px-4 pt-3 pb-[max(0.75rem,var(--safe-bottom))] wide:pb-4">{footer}</footer>}
      </div>
    </Overlay>
  );
}
