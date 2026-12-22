import { asset } from "@/lib/site";

/** Картинки рисует scripts/build-board.mts. Переменные CSS задаёт lib/look.ts, если выбран другой вид. */
export const BOARD_IMAGE = `var(--board-image, url(${asset("/board/board.webp")}))`;

/** Фигура: "wK", "bN". */
export function PieceImage({ piece, className = "aspect-square w-full" }: { piece: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block bg-contain bg-center bg-no-repeat ${className}`}
      style={{ backgroundImage: `var(--piece-${piece}, url(${asset(`/board/${piece}.webp`)}))` }}
    />
  );
}
