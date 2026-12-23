"use client";

import dynamic from "next/dynamic";
import { BOARD_IMAGE } from "./PieceImage";

/** Отдельная функция, чтобы заранее загружался тот же файл: для import() прямо внутри dynamic Next создаёт ещё один. */
export const loadBoard = () => import("./Board");

/** Доска рисуется только в браузере; до загрузки место под неё уже занято. */
export const LazyBoard = dynamic(loadBoard, {
  ssr: false,
  loading: () => (
    <div
      className="aspect-square w-full wide:rounded-md"
      style={{ background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 100% 100%` }}
    />
  ),
});
