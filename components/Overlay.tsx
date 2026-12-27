"use client";

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";

/** Сколько длится закрытие. Движение описано в globals.css. */
const LEAVE_MS = 220;

/** Верхнее открытое окно. Плашки о вызовах встают внутрь него: под окном их было бы не видно и не нажать. */
export const useTopWindow = create<{ node: HTMLElement | null }>(() => ({ node: null }));

type Props = {
  open: boolean;
  onClose: () => void;
  label: string;
  id: string;
  /** id кнопки, на которую вернётся фокус. */
  opener: string;
  /** Окно открывается и на компьютере, а не только на телефоне. */
  anywhere?: boolean;
  children: ReactNode;
};

/** Окно поверх страницы: фон размыт, закрывается по Escape и нажатием мимо. */
export function Overlay(props: Props) {
  const { open } = props;
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    // Таймер, а не transitionend: без движения это событие может не прийти.
    const timer = setTimeout(() => setShown(false), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [open, shown]);
  return shown ? <Dialog {...props} /> : null;
}

/** Пока окно закрывается, его содержимое не меняется, чтобы ничего не мигало напоследок. */
const Still = memo(
  function Still({ children }: Pick<Props, "open" | "children">) {
    return children;
  },
  (_, next) => !next.open,
);

function Dialog({ open, onClose, label, id, opener, anywhere = false, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keyboard = useRef(false);

  useEffect(() => {
    const node = dialog.current!;
    if (open && !node.open) node.showModal();
    node.focus({ preventScroll: true });
    // Браузер должен увидеть закрытое состояние, иначе движения не будет.
    node.getBoundingClientRect();
    node.toggleAttribute("data-open", open);
  }, [open]);

  useEffect(() => {
    const { node: below } = useTopWindow.getState();
    useTopWindow.setState({ node: dialog.current });
    return () => useTopWindow.setState({ node: below });
  }, []);

  useEffect(
    // Без focusVisible Safari обводит кнопку и после нажатия пальцем.
    () => () => document.getElementById(opener)?.focus({ preventScroll: true, focusVisible: keyboard.current } as FocusOptions),
    [opener],
  );

  // Окна телефона на широком экране не видно: открытым оно не давало бы ничего нажать.
  useEffect(() => {
    if (anywhere) return;
    const wide = matchMedia("(width >= 62rem)");
    wide.addEventListener("change", onClose);
    return () => wide.removeEventListener("change", onClose);
  }, [anywhere, onClose]);

  return (
    <dialog
      ref={dialog}
      id={id}
      aria-label={label}
      aria-modal="true"
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Второй Escape подряд браузер не даёт отменить и закрывает окно сам.
      onClose={() => dialog.current?.open || onClose()}
      onKeyDown={() => { keyboard.current = true; }}
      onPointerDown={() => { keyboard.current = false; }}
      className={`fixed inset-0 m-0 size-full max-h-none max-w-none overflow-visible bg-transparent text-ink outline-none backdrop:bg-transparent ${anywhere ? "" : "wide:hidden"}`}
    >
      <div className="veil" data-testid="veil" onClick={onClose} />
      <Still open={open}>{children}</Still>
    </dialog>
  );
}
