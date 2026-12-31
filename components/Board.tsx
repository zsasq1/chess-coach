"use client";

import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chessboard } from "react-chessboard";
import { PIECE } from "@/lib/chess/pieces";
import { premoveTargets } from "@/lib/chess/premove";
import type { SquareArrow } from "@/lib/coach/facts";
import type { MoveClass } from "@/lib/engine/classify";
import { useSettings } from "@/lib/game/settings";
import { useRushing } from "./HoldButton";
import { classColor, MoveBadge } from "./MoveBadge";
import { BOARD_IMAGE, LAST_MOVE, PieceImage } from "./PieceImage";

export type BoardProps = {
  id: string;
  fen: string;
  orientation: Color;
  /** Чьими фигурами сейчас можно ходить. both — за обе стороны по очереди. */
  movable: Color | "both" | null;
  onMove?: (from: string, to: string, promotion?: string) => boolean;
  /** wrong — этот ход не подошёл и сейчас вернётся назад. cls — поля хода красятся в цвет его оценки. */
  lastMove?: { from: string; to: string; wrong?: boolean; cls?: MoveClass } | null;
  arrows?: SquareArrow[];
  hintSquare?: string | null;
  badge?: { square: string; cls: MoveClass } | null;
  /** Сейчас ходит соперник, а свои ходы делаются заранее. from — позиция, от которой они считаются. */
  premove?: { from: string; onCancel: () => void } | null;
  /** Поля ходов, сделанных заранее. */
  planned?: string[];
  /** Спрашивать, во что превратить пешку, даже если в настройках всегда ферзь. */
  askPromotion?: boolean;
  /** Ответ — само поле, а не ход: нажатое или то, куда принесли фигуру. false — фигура вернётся. Фигуры не выбираются, правила не проверяются. */
  onSquare?: (square: string) => boolean;
  /** Поля, закрашенные своим цветом. */
  paint?: Record<string, string>;
  /** Буквы и цифры по краям доски. */
  labels?: boolean;
};

const ARROW_COLOR: Record<SquareArrow["kind"], string> = { threat: "#d8432f", idea: "#e6a02c", hint: "#7cc04f" };
const PROMOTIONS: PieceSymbol[] = ["q", "r", "b", "n"];

// Фигуры лежат выше стрелок: иначе остриё закрывает фигуру.
const PIECES = Object.fromEntries(
  ["w", "b"].flatMap((color) =>
    ["P", "N", "B", "R", "Q", "K"].map((type) => [
      color + type,
      () => <PieceImage piece={color + type} className="relative z-[6] aspect-square w-full" />,
    ]),
  ),
);

// Буквы и цифры мелкие и стоят в самом углу поля, поэтому лежат выше фигур и почти их не задевают. Ореол цвета поля отделяет их от рисунка доски.
const LABEL: CSSProperties = { zIndex: 7, fontSize: "clamp(9px, 2.5vw, 13px)", lineHeight: 1, pointerEvents: "none" };
const halo = (color: string) => `0 0 0.15em ${color}, 0 0 0.3em ${color}`;

const WRONG_MOVE = "rgb(216 67 47 / 0.55)";
const PLANNED = "rgb(222 62 48 / 0.68)";
const MARK = "rgb(92 168 214 / 0.85)";
const dot = `radial-gradient(circle, ${MARK} 17%, transparent 19%)`;
const ring = `radial-gradient(circle, transparent 60%, ${MARK} 62%, ${MARK} 69%, transparent 71%)`;

/** Значок оценки: размер и насколько он выходит за своё поле, в процентах от доски. От края доски он на столько же отступает. */
const BADGE = 5.2;
const BADGE_OUT = 0.6;

function squarePosition(square: string, orientation: Color): { column: number; row: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return orientation === "w" ? { column: file, row: 7 - rank } : { column: 7 - file, row: rank };
}

/** Сколько полей изменилось между позициями. */
function difference(before: string, after: string): number {
  const [a, b] = [before, after].map((fen) => fen.split(" ")[0].replace(/\d/g, (n) => " ".repeat(Number(n))));
  return [...a].filter((piece, i) => piece !== b[i]).length;
}
/** Ход и ответ на него меняют не больше восьми полей: столько выходит, когда рокируют обе стороны. */
const TWO_MOVES = 8;
/** Пока ходы бегут под удержанием, фигура успевает доехать до следующего хода. */
const RUSH_MS = 45;

type Target = { to: string; captured: boolean; promotion?: string };

/** Куда можно пойти с поля. early — позиция, от которой считаются ходы заранее. */
function movesFrom(chess: Chess, square: string, early?: string): Target[] {
  if (early) return premoveTargets(early, square).map((to) => ({ to, captured: Boolean(chess.get(to)) }));
  return chess.moves({ square: square as Square, verbose: true }).map(({ to, captured, promotion }) => ({ to, captured: Boolean(captured), promotion }));
}

/** Свои стрелки вместо библиотечных: те рисуют ход коня углом, и две стрелки вилки сливаются в одну линию. */
function Arrows({ arrows, orientation, chess }: { arrows: SquareArrow[]; orientation: Color; chess: Chess }) {
  return (
    <svg viewBox="0 0 8 8" className="pointer-events-none absolute inset-0 z-[5] size-full" aria-hidden="true" data-testid="arrows">
      {arrows.filter(({ from, to }) => from !== to).map(({ from, to, kind }) => {
        const start = squarePosition(from, orientation);
        const end = squarePosition(to, orientation);
        const [dx, dy] = [end.column - start.column, end.row - start.row];
        // Остриё — в центре поля, а если там стоит фигура, то у её края: под фигурой его не видно.
        const length = Math.hypot(dx, dy) - (chess.get(to as Square) ? 0.34 : 0.02);
        // Рисуем стрелку вправо, затем поворачиваем. Начало чуть отступает от фигуры.
        return (
          <path
            key={`${from}${to}${kind}`}
            d={`M.3-.085H${length - 0.34}V-.23L${length} 0L${length - 0.34} .23V.085H.3z`}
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
  id, fen, orientation, movable: side, onMove, lastMove, arrows = [], hintSquare, badge, premove, planned = [], askPromotion = false,
  onSquare, paint = {}, labels = true,
}: BoardProps) {
  const settings = useSettings();
  const rushing = useRushing();
  const [picked, setPicked] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ fen: string; from: string; to: string } | null>(null);
  // В тренажёре доски королей может не быть.
  const chess = useMemo(() => new Chess(fen, { skipValidation: true }), [fen]);
  const movable = side === "both" ? chess.turn() : side;
  const early = premove?.from;
  // Далёкая позиция появляется сразу, на новой доске: иначе вся расстановка едет через доску.
  const [shown, setShown] = useState({ fen, early: Boolean(early), setup: 0 });
  if (shown.fen !== fen || shown.early !== Boolean(early)) {
    setShown({ fen, early: Boolean(early), setup: shown.setup + (difference(shown.fen, fen) > TWO_MOVES ? 1 : 0) });
    // Выбор относится к позиции и после хода исчезает. Но если соперник сходил, пока фигура выбрана заранее, она остаётся в руке.
    if (shown.fen !== fen && !(shown.early && picked && chess.get(picked as Square)?.color === movable)) setPicked(null);
  }
  const canMove = movable !== null && (Boolean(early) || chess.turn() === movable);
  const selected = canMove ? picked : null;
  const promoting = canMove && promotion?.fen === fen ? promotion : null;

  const targets = useMemo(() => (selected ? movesFrom(chess, selected, early) : []), [chess, selected, early]);

  function attempt(from: string, to: string): boolean {
    if (onSquare) return onSquare(to);
    if (!canMove || !onMove) return false;
    const move = (from === selected ? targets : movesFrom(chess, from, early)).find((m) => m.to === to);
    if (!move) return false;
    setPicked(null);
    if (!move.promotion) return onMove(from, to);
    if (settings.autoQueen && !askPromotion) return onMove(from, to, "q");
    setPromotion({ fen, from, to });
    return false;
  }
  // Библиотека запоминает обработчик в начале перетаскивания, а за это время соперник мог сходить.
  const drop = useRef(attempt);
  useLayoutEffect(() => {
    drop.current = attempt;
  });

  function handleSquare(square: string) {
    if (onSquare) return void onSquare(square);
    if (!canMove) return;
    if (selected && selected !== square && attempt(selected, square)) return;
    const own = chess.get(square as Square)?.color === movable;
    // Фигурой, которая уже сходила заранее, можно пойти ещё раз, если разрешено несколько ходов.
    const pick = own && selected !== square && (early === fen || !planned.includes(square));
    setPicked(pick ? square : null);
    // Нажатие мимо отменяет ходы заранее, а снять выбор с фигуры, которая ещё не ходила, можно и без этого.
    if (!pick && (selected !== square || planned.includes(square))) premove?.onCancel();
  }

  const styles: Record<string, CSSProperties> = {};
  if (lastMove && (settings.lastMove || lastMove.wrong)) {
    const backgroundColor = lastMove.wrong ? WRONG_MOVE : lastMove.cls ? `color-mix(in srgb, ${classColor(lastMove.cls)} 58%, transparent)` : LAST_MOVE;
    styles[lastMove.from] = { backgroundColor };
    styles[lastMove.to] = { backgroundColor };
  }
  for (const square of planned) styles[square] = { backgroundColor: PLANNED };
  for (const [square, backgroundColor] of Object.entries(paint)) styles[square] = { backgroundColor };
  if (chess.isCheck()) {
    const king = chess.findPiece({ type: "k", color: chess.turn() })[0];
    if (king) styles[king] = { background: "radial-gradient(circle, rgb(216 67 47 / 0.95) 20%, rgb(216 67 47 / 0.15) 75%)" };
  }
  if (hintSquare) styles[hintSquare] = { boxShadow: "inset 0 0 0 0.28em #7cc04f" };
  if (selected) styles[selected] = { backgroundColor: "rgb(62 132 180 / 0.72)" };
  for (const { to, captured } of settings.legalMoves ? targets : []) {
    styles[to] = { ...styles[to], backgroundImage: captured ? ring : dot };
  }

  // Значок стоит в верхнем правом углу своего поля: чуть выступает за него, но соседнюю фигуру не закрывает.
  const badgeAt = badge ? squarePosition(badge.square, orientation) : null;
  const promoteAt = promoting ? squarePosition(promoting.to, orientation) : null;

  return (
    <div
      // Под пальцем фигуру не видно, поэтому на телефоне она поднимается над ним и становится крупнее.
      className="board relative aspect-square w-full select-none [--held:scale(1.15)] pointer-coarse:[--held:translateY(-65%)_scale(1.6)]"
      data-testid="board"
      data-fen={fen}
    >
      <div className="absolute inset-0 overflow-hidden wide:rounded-md">
        <Chessboard
          key={`${orientation}${shown.setup}`}
          options={{
            id,
            position: fen,
            boardOrientation: orientation === "w" ? "white" : "black",
            animationDurationInMs: rushing ? RUSH_MS : settings.fastAnimation ? 90 : 180,
            allowDragging: canMove,
            allowDragOffBoard: false,
            dragActivationDistance: 4,
            canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === movable,
            onPieceDrop: ({ sourceSquare, targetSquare }) => Boolean(targetSquare) && drop.current(sourceSquare, targetSquare!),
            onPieceDrag: ({ square }) => square && !onSquare && setPicked(square),
            onSquareClick: ({ square }) => handleSquare(square),
            draggingPieceStyle: { transform: "var(--held)" },
            dropSquareStyle: { boxShadow: "inset 0 0 0 0.2rem rgb(255 255 255 / 0.85)" },
            squareStyles: styles,
            showNotation: labels,
            pieces: PIECES,
            boardStyle: { background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 100% 100%` },
            darkSquareStyle: { backgroundColor: "transparent" },
            lightSquareStyle: { backgroundColor: "transparent" },
            darkSquareNotationStyle: { color: "#e4e2dc", fontWeight: 700, textShadow: halo("rgb(40 39 37 / 0.8)") },
            lightSquareNotationStyle: { color: "#33312e", fontWeight: 700, textShadow: halo("rgb(214 212 205 / 0.8)") },
            alphaNotationStyle: { ...LABEL, right: "0.15em", bottom: "0.15em" },
            numericNotationStyle: { ...LABEL, left: "0.15em", top: "0.15em" },
          }}
        />
        <Arrows arrows={arrows} orientation={orientation} chess={chess} />
      </div>
      {badge && badgeAt && (
        <div
          key={`${badge.square}${badge.cls}${fen}`}
          className="badge-pop pointer-events-none absolute z-10 drop-shadow-md"
          style={{
            width: `${BADGE}%`,
            left: `${Math.min((badgeAt.column + 1) * 12.5 + BADGE_OUT, 100 - BADGE_OUT) - BADGE}%`,
            top: `${Math.max(badgeAt.row * 12.5 - BADGE_OUT, BADGE_OUT)}%`,
          }}
        >
          <MoveBadge cls={badge.cls} size="100%" />
        </div>
      )}
      {promoting && promoteAt && (
        <div className="absolute inset-0 z-20 animate-appear bg-black/45 filter-none! [--from-y:0]" onClick={() => setPromotion(null)}>
          <div
            role="dialog"
            aria-label="Во что превратить пешку?"
            className="cascade absolute flex w-[12.5%] flex-col overflow-hidden rounded-md bg-paper shadow-xl"
            style={{ left: `${promoteAt.column * 12.5}%`, ...(promoteAt.row === 0 ? { top: 0 } : { bottom: 0, "--fall": "calc(var(--n) * 1.1rem + 0.75rem)" }) } as CSSProperties}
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
