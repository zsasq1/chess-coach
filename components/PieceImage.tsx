import { asset } from "@/lib/site";

/** Картинки рисует scripts/build-board.mts. */
export const BOARD_IMAGE = `url(${asset("/board/board.webp")})`;

/** Фигура: "wK", "bN". */
export function PieceImage({ piece, className = "aspect-square w-full" }: { piece: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block bg-contain bg-center bg-no-repeat ${className}`}
      style={{ backgroundImage: `url(${asset(`/board/${piece}.webp`)})` }}
    />
  );
}
