"use client";

import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { useMemo, useState, type CSSProperties } from "react";
import { Chessboard } from "react-chessboard";
import { PIECE } from "@/lib/chess/pieces";
import type { SquareArrow } from "@/lib/coach/facts";
import type { MoveClass } from "@/lib/engine/classify";
import { MoveBadge } from "./MoveBadge";
import { BOARD_IMAGE, PieceImage } from "./PieceImage";

export type BoardProps = {
  id: string;
  fen: string;
  orientation: Color;
  /** Чьими фигурами сейчас можно ходить. */
  movable: Color | null;
  onMove?: (from: string, to: string, promotion?: string) => boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: SquareArrow[];
  hintSquare?: string | null;
  badge?: { square: string; cls: MoveClass } | null;
};

const ARROW_COLOR: Record<SquareArrow["kind"], string> = { threat: "#d8432f", idea: "#e6a02c", hint: "#7cc04f" };
const PROMOTIONS: PieceSymbol[] = ["q", "r", "b", "n"];

const PIECES = Object.fromEntries(
  ["w", "b"].flatMap((color) => ["P", "N", "B", "R", "Q", "K"].map((type) => [color + type, () => <PieceImage piece={color + type} />])),
);

const LAST_MOVE = "rgb(62 112 148 / 0.48)";
const MARK = "rgb(92 168 214 / 0.85)";
const dot = `radial-gradient(circle, ${MARK} 17%, transparent 19%)`;
const ring = `radial-gradient(circle, transparent 60%, ${MARK} 62%, ${MARK} 69%, transparent 71%)`;

function squarePosition(square: string, orientation: Color): { column: number; row: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return orientation === "w" ? { column: file, row: 7 - rank } : { column: 7 - file, row: rank };
}

/** Свои стрелки вместо библиотечных: те рисуют ход коня углом, и две стрелки вилки сливаются в одну линию. */
function Arrows({ arrows, orientation }: { arrows: SquareArrow[]; orientation: Color }) {
  return (
    <svg viewBox="0 0 8 8" className="pointer-events-none absolute inset-0 z-[5] size-full" aria-hidden="true" data-testid="arrows">
      {arrows.filter(({ from, to }) => from !== to).map(({ from, to, kind }) => {
        const start = squarePosition(from, orientation);
        const end = squarePosition(to, orientation);
        const [dx, dy] = [end.column - start.column, end.row - start.row];
        const length = Math.hypot(dx, dy);
        // Рисуем стрелку вправо, затем поворачиваем. Начало чуть отступает от фигуры, остриё — в центре поля.
        return (
          <path
            key={`${from}${to}${kind}`}
            d={`M.3-.085H${length - 0.36}V-.23L${length - 0.02} 0L${length - 0.36} .23V.085H.3z`}
            transform={`translate(${start.column + 0.5} ${start.row + 0.5}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
            fill={ARROW_COLOR[kind]}
            opacity="0.82"
          />
        );
      })}
    </svg>
  );
}

export default function Board({
  id, fen, orientation, movable, onMove, lastMove, arrows = [], hintSquare, badge,
}: BoardProps) {
  const [picked, setPicked] = useState<{ fen: string; square: string } | null>(null);
  const [promotion, setPromotion] = useState<{ fen: string; from: string; to: string } | null>(null);
  const chess = useMemo(() => new Chess(fen), [fen]);
  // Выбор и превращение относятся к конкретной позиции и сами исчезают после хода.
  const selected = picked?.fen === fen ? picked.square : null;
  const promoting = promotion?.fen === fen ? promotion : null;
  const canMove = movable !== null && chess.turn() === movable;

  const targets = useMemo(
    () => (selected && canMove ? chess.moves({ square: selected as Square, verbose: true }) : []),
    [chess, selected, canMove],
  );

  function attempt(from: string, to: string): boolean {
    if (!canMove || !onMove) return false;
    const move = chess.moves({ square: from as Square, verbose: true }).find((m) => m.to === to);
    if (!move) return false;
    setPicked(null);
    if (move.promotion) {
      setPromotion({ fen, from, to });
      return false;
    }
    return onMove(from, to);
  }

  function handleSquare(square: string) {
    if (!canMove) return;
    if (selected && selected !== square && attempt(selected, square)) return;
    const own = chess.get(square as Square)?.color === movable;
    setPicked(own && selected !== square ? { fen, square } : null);
  }

  const styles: Record<string, CSSProperties> = {};
  if (lastMove) {
    styles[lastMove.from] = { backgroundColor: LAST_MOVE };
    styles[lastMove.to] = { backgroundColor: LAST_MOVE };
  }
  if (chess.isCheck()) {
    const king = chess.findPiece({ type: "k", color: chess.turn() })[0];
    if (king) styles[king] = { background: "radial-gradient(circle, rgb(216 67 47 / 0.95) 20%, rgb(216 67 47 / 0.15) 75%)" };
  }
  if (hintSquare) styles[hintSquare] = { boxShadow: "inset 0 0 0 0.28em #7cc04f" };
  if (selected) styles[selected] = { backgroundColor: "rgb(62 132 180 / 0.72)" };
  for (const move of targets) {
    styles[move.to] = { ...styles[move.to], backgroundImage: move.captured ? ring : dot };
  }

  const badgeAt = badge ? squarePosition(badge.square, orientation) : null;
  const promoteAt = promoting ? squarePosition(promoting.to, orientation) : null;

  return (
    <div className="relative aspect-square w-full select-none" data-testid="board" data-fen={fen}>
      <div className="absolute inset-0 overflow-hidden wide:rounded-md">
        <Chessboard
          options={{
            id,
            position: fen,
            boardOrientation: orientation === "w" ? "white" : "black",
            animationDurationInMs: 180,
            allowDragging: canMove,
            allowDragOffBoard: false,
            dragActivationDistance: 4,
            canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === movable,
            onPieceDrop: ({ sourceSquare, targetSquare }) => Boolean(targetSquare) && attempt(sourceSquare, targetSquare!),
            onPieceDrag: ({ square }) => square && setPicked({ fen, square }),
            onSquareClick: ({ square }) => handleSquare(square),
            squareStyles: styles,
            pieces: PIECES,
            boardStyle: { background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 100% 100%` },
            darkSquareStyle: { backgroundColor: "transparent" },
            lightSquareStyle: { backgroundColor: "transparent" },
            darkSquareNotationStyle: { color: "rgb(255 255 255 / 0.62)", fontWeight: 700 },
            lightSquareNotationStyle: { color: "rgb(0 0 0 / 0.5)", fontWeight: 700 },
          }}
        />
        <Arrows arrows={arrows} orientation={orientation} />
      </div>
      {badge && badgeAt && (
        <div
          key={`${badge.square}${badge.cls}${fen}`}
          className="badge-pop pointer-events-none absolute z-10 drop-shadow-md"
          style={{
            width: "5.600%",
            left: `${Math.min(badgeAt.column * 12.5 + 9, 94.5)}%`,
            top: `${Math.max(badgeAt.row * 12.5 - 2.2, 0)}%`,
          }}
        >
          <MoveBadge cls={badge.cls} size="100%" />
        </div>
      )}
      {promoting && promoteAt && (
        <div className="absolute inset-0 z-20 bg-black/45" onClick={() => setPromotion(null)}>
          <div
            role="dialog"
            aria-label="Во что превратить пешку?"
            className="absolute flex w-[12.5%] flex-col overflow-hidden rounded-md bg-paper shadow-xl"
            style={{ left: `${promoteAt.column * 12.5}%`, ...(promoteAt.row === 0 ? { top: 0 } : { bottom: 0 }) }}
          >
            {PROMOTIONS.map((type) => (
              <button
                key={type}
                type="button"
                aria-label={PIECE[type].nom}
                className="aspect-square w-full hover:bg-brass/50"
                onClick={(event) => {
                  event.stopPropagation();
                  setPromotion(null);
                  onMove?.(promoting.from, promoting.to, type);
                }}
              >
                <PieceImage piece={`${movable}${type.toUpperCase()}`} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
