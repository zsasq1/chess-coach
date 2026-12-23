"use client";

import { Icon } from "./icons";

/** Кнопка «три чёрточки» слева вверху. Открывает разделы сайта. */
export function MenuButton() {
  return (
    <button type="button" aria-label="Разделы" className="grid size-11 shrink-0 place-items-center rounded-lg wide:hidden">
      <Icon name="menu" />
    </button>
  );
}
