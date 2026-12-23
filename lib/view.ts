import { useLayoutEffect } from "react";

let opened = false;

/**
 * Открывает другой экран той же страницы: меняются только параметры адреса, например "?view=level".
 * router.push здесь не годится: на GitHub Pages он сначала ждёт файл с сервера, и нажатие срабатывает с задержкой.
 */
export function openView(search: string): void {
  opened = true;
  window.history.pushState(null, "", search);
}

/** Новый экран начинается сверху. При возврате «назад» место на странице восстанавливает браузер. */
export function useViewTop(view: string | null): void {
  useLayoutEffect(() => {
    if (!opened) return;
    opened = false;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);
}
