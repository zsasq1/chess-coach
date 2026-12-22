"use client";

import dynamic from "next/dynamic";
import { BOARD_IMAGE } from "./PieceImage";

/** Доска рисуется только в браузере; до загрузки место под неё уже занято. */
export const LazyBoard = dynamic(() => import("./Board"), {
  ssr: false,
  loading: () => (
    <div
      className="aspect-square w-full wide:rounded-md"
      style={{ background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 100% 100%` }}
    />
  ),
});
