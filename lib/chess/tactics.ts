import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { tryMove } from "./notation";
import { other, VALUE } from "./pieces";

export type Placed = { type: PieceSymbol; color: Color; square: Square };
export type Hanging = Placed & { gain: number; undefended: boolean; attackers: Placed[] };
export type LinePiece = { attacker: Placed; front: Placed; behind: Placed };

export function piecesOf(chess: Chess, color?: Color): Placed[] {
  return chess
    .board()
    .flat()
    .filter((p): p is Placed => p !== null && (color === undefined || p.color === color));
}

/** Та же позиция, но ход другой стороны. null, если так быть не может (король остаётся под шахом). */
export function withTurn(fen: string, color: Color): Chess | null {
  const parts = fen.split(" ");
  if (parts[1] === color) return new Chess(fen);
  parts[1] = color;
  parts[3] = "-";
  try {
    const chess = new Chess(parts.join(" "));
    const king = chess.findPiece({ type: "k", color: other(color) })[0];
    return king && chess.isAttacked(king, color) ? null : chess;
  } catch {
    return null;
  }
}

/** Сколько материала выигрывает сторона `by`, начиная размен на поле `target`. */
export function exchangeGain(fen: string, target: Square, by: Color): number {
  const chess = new Chess(fen, { skipValidation: true });
  const capture = (side: Color): number => {
    const victim = chess.get(target);
    if (!victim) return 0;
    const attacker = chess
      .attackers(target, side)
      .map((square) => ({ square, ...chess.get(square)! }))
      .sort((a, b) => VALUE[a.type] - VALUE[b.type])[0];
    if (!attacker) return 0;
    chess.remove(attacker.square);
    chess.remove(target);
    chess.put({ type: attacker.type, color: side }, target);
    const illegal = attacker.type === "k" && chess.attackers(target, other(side)).length > 0;
    const gain = illegal ? 0 : VALUE[victim.type] - capture(other(side));
    chess.remove(target);
    chess.put(victim, target);
    chess.put({ type: attacker.type, color: side }, attacker.square);
    return Math.max(0, gain);
  };
  return capture(by);
}

/**
 * Может ли ходящая сторона забрать фигуру на поле `target`, не подставив своего короля.
 * Через chess.moves() было бы в десятки раз дольше: он описывает каждый ход словами.
 */
function canCapture(chess: Chess, target: Square): boolean {
  const side = chess.turn();
  const victim = chess.get(target)!;
  return chess.attackers(target, side).some((from) => {
    const attacker = chess.get(from)!;
    chess.remove(from);
    chess.remove(target);
    chess.put(attacker, target);
    const king = chess.findPiece({ type: "k", color: side })[0];
    const legal = !king || !chess.isAttacked(king, other(side));
    chess.remove(target);
    chess.put(victim, target);
    chess.put(attacker, from);
    return legal;
  });
}

/** Фигуры стороны `color`, которые соперник может выгодно забрать. Самые ценные первыми. */
export function hangingPieces(fen: string, color: Color): Hanging[] {
  const enemy = other(color);
  const enemyTurn = withTurn(fen, enemy);
  if (!enemyTurn) return [];
  const chess = new Chess(fen);
  return piecesOf(chess, color)
    .filter((p) => p.type !== "k" && canCapture(enemyTurn, p.square))
    .map((p) => ({
      ...p,
      gain: exchangeGain(fen, p.square, enemy),
      undefended: chess.attackers(p.square, color).length === 0,
      attackers: chess.attackers(p.square, enemy).map((square) => ({ square, ...chess.get(square)! })),
    }))
    .filter((p) => p.gain > 0)
    .sort((a, b) => b.gain - a.gain || VALUE[b.type] - VALUE[a.type]);
}

/** Останется ли задняя фигура добычей, когда передняя уйдёт с линии: её может защищать другая. */
function leavesPrey(fen: string, { attacker, front, behind }: LinePiece): boolean {
  const cleared = new Chess(fen);
  cleared.remove(front.square);
  return exchangeGain(cleared.fen(), behind.square, attacker.color) >= 2;
}

/** Чужие фигуры, на которые нападает фигура с поля `from`. */
export function targetsOf(chess: Chess, from: Square): Placed[] {
  const piece = chess.get(from);
  if (!piece) return [];
  return piecesOf(chess, other(piece.color)).filter((p) => chess.attackers(p.square, piece.color).includes(from));
}

const DIRECTIONS: Record<string, number[][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
DIRECTIONS.q = [...DIRECTIONS.b, ...DIRECTIONS.r];

/** Пары чужих фигур на одной линии с дальнобойной фигурой: заготовка для связки и сквозного удара. */
export function linePieces(chess: Chess, from: Square): LinePiece[] {
  const piece = chess.get(from);
  const directions = piece && DIRECTIONS[piece.type];
  if (!piece || !directions) return [];
  const result: LinePiece[] = [];
  for (const [df, dr] of directions) {
    let file = from.charCodeAt(0) - 97 + df;
    let rank = Number(from[1]) + dr;
    const found: Placed[] = [];
    while (file >= 0 && file < 8 && rank >= 1 && rank <= 8 && found.length < 2) {
      const square = (String.fromCharCode(97 + file) + rank) as Square;
      const hit = chess.get(square);
      if (hit) {
        if (hit.color === piece.color) break;
        found.push({ ...hit, square });
      }
      file += df;
      rank += dr;
    }
    if (found.length === 2) {
      result.push({ attacker: { ...piece, square: from }, front: found[0], behind: found[1] });
    }
  }
  return result;
}

export type MoveMotifs = {
  move: Move;
  mate: boolean;
  check: boolean;
  /** Чистый выигрыш материала от взятия с учётом ответного размена. */
  captureGain: number;
  /** Взявшую фигуру можно взять в ответ. Выгодно ли это, говорит captureGain. */
  guarded: boolean;
  /** Ход отдаёт материал: фигуру можно выгодно забрать. */
  sacrifice: number;
  fork: Placed[];
  pin: LinePiece | null;
  skewer: LinePiece | null;
  discovered: Placed[];
  /** Новое нападение на одну ценную или незащищённую фигуру. */
  attacks: Placed | null;
  rescues: Hanging | null;
  castles: boolean;
  develops: boolean;
  center: boolean;
  promotes: boolean;
};

export function moveMotifs(fen: string, uci: string): MoveMotifs | null {
  const before = new Chess(fen);
  const after = new Chess(fen);
  const move = tryMove(after, uci);
  if (!move) return null;
  const us = move.color;
  const them = other(us);
  const afterFen = after.fen();
  const mover = after.get(move.to)!;

  const loose = (p: Placed): boolean =>
    p.type === "k" || VALUE[p.type] > VALUE[mover.type] || exchangeGain(afterFen, p.square, us) > 0;

  const moverGain = mover.type === "k" ? 0 : exchangeGain(afterFen, move.to, them);
  const moverSafe = moverGain === 0;
  const targets = targetsOf(after, move.to).filter((p) => p.type !== "p" && loose(p));
  const already = new Set(targetsOf(before, move.from).map((p) => p.square));

  const lines = linePieces(after, move.to);
  const pin = lines.find((l) => l.front.type !== "p" && VALUE[l.behind.type] > VALUE[l.front.type]) ?? null;
  const skewer =
    lines.find(
      (l) => VALUE[l.front.type] > VALUE[l.behind.type] && VALUE[l.front.type] > VALUE[mover.type] && VALUE[l.behind.type] >= 3 && leavesPrey(afterFen, l),
    ) ?? null;

  const discovered = piecesOf(after, us)
    .filter((p) => p.square !== move.to && DIRECTIONS[p.type])
    .flatMap((p) => {
      const old = new Set(targetsOf(before, p.square).map((t) => t.square));
      return targetsOf(after, p.square).filter(
        (t) =>
          !old.has(t.square) &&
          before.get(t.square) &&
          (t.type === "k" || VALUE[t.type] > VALUE[p.type] || exchangeGain(afterFen, t.square, us) >= 3),
      );
    });

  const wasHanging = hangingPieces(fen, us);
  const stillHanging = new Set(hangingPieces(afterFen, us).map((p) => p.square));
  // Защитник, которого самого заберут даром, никого не спас. А шах спасает только на один ход: ответят на него — и заберут.
  const rescues =
    wasHanging.find((p) => p.gain >= 2 && (p.square === move.from || (moverSafe && !after.isCheck())) && !stillHanging.has(p.square === move.from ? move.to : p.square)) ?? null;

  const fresh = targets.filter((p) => !already.has(p.square) && p.type !== "k");
  return {
    move,
    mate: after.isCheckmate(),
    check: after.isCheck(),
    captureGain: move.captured ? VALUE[move.captured] - moverGain : 0,
    guarded: Boolean(move.captured) && canCapture(after, move.to),
    sacrifice: Math.max(0, moverGain - (move.captured ? VALUE[move.captured] : 0)),
    fork: targets.length >= 2 && moverSafe ? targets : [],
    pin: moverSafe ? pin : null,
    skewer: moverSafe ? skewer : null,
    discovered,
    attacks: moverSafe && fresh.length ? fresh.sort((a, b) => VALUE[b.type] - VALUE[a.type])[0] : null,
    rescues,
    castles: move.isKingsideCastle() || move.isQueensideCastle(),
    develops: undevelopedMinors(before, us).some(({ square }) => square === move.from),
    center: move.piece === "p" && ["e4", "d4", "e5", "d5", "c4", "c5"].includes(move.to) && gamePhase(before) !== "endgame",
    promotes: Boolean(move.promotion),
  };
}

/** Ход подставляет пешку: теперь её можно забрать даром, а раньше было нельзя. */
export function offersPawn({ before, after, color, to }: Move): boolean {
  const next = new Chess(after);
  const them = other(color);
  return piecesOf(next, color).some(
    ({ type, square }) =>
      type === "p" && next.attackers(square, them).length > 0 && exchangeGain(after, square, them) >= 1 &&
      (square === to || exchangeGain(before, square, them) < 1),
  );
}

export function material(chess: Chess, color: Color): number {
  return piecesOf(chess, color).reduce((sum, p) => sum + (p.type === "k" ? 0 : VALUE[p.type]), 0);
}

export type LineOutcome = {
  /** Изменение материала для стороны `side`. */
  swing: number;
  /** Что каждая сторона забрала, без равных разменов. */
  won: PieceSymbol[];
  lost: PieceSymbol[];
  promotes: boolean;
};

/** Убирает равные размены: конь за слона, ладья за ладью. */
function unbalanced(won: PieceSymbol[], lost: PieceSymbol[]): [PieceSymbol[], PieceSymbol[]] {
  const rest = [...lost];
  const extra = won.filter((type) => {
    const index = rest.findIndex((t) => VALUE[t] === VALUE[type]);
    if (index === -1) return true;
    rest.splice(index, 1);
    return false;
  });
  const byValue = (a: PieceSymbol, b: PieceSymbol) => VALUE[b] - VALUE[a];
  return [extra.sort(byValue), rest.sort(byValue)];
}

/**
 * Чем кончится вариант движка для стороны `side`: смотрим на последнюю
 * спокойную точку, а не на середину размена.
 */
export function lineOutcome(fen: string, line: string[], side: Color, maxPlies = 8): LineOutcome {
  const chess = new Chess(fen);
  const balance = () => material(chess, side) - material(chess, other(side));
  const start = balance();
  const won: PieceSymbol[] = [];
  const lost: PieceSymbol[] = [];
  let promoted = false;
  let result: LineOutcome = { swing: 0, won: [], lost: [], promotes: false };
  const plies = line.slice(0, maxPlies);
  for (let i = 0; i < plies.length; i++) {
    const move = tryMove(chess, plies[i]);
    if (!move) break;
    if (move.captured) (move.color === side ? won : lost).push(move.captured);
    if (move.promotion && move.color === side) promoted = true;
    const next = plies[i + 1];
    const nextIsCapture = next !== undefined && chess.get(next.slice(2, 4) as Square) !== undefined;
    const quiet = !nextIsCapture && hangingPieces(chess.fen(), other(chess.turn())).every((p) => p.gain < 2);
    if (quiet || (next === undefined && i === 0)) {
      const swing = balance() - start;
      const [extraWon, extraLost] = unbalanced(won, lost);
      result = { swing, won: extraWon, lost: extraLost, promotes: promoted && swing >= 5 };
    }
  }
  return result;
}

export const lineSwing = (fen: string, line: string[], side: Color, maxPlies?: number): number =>
  lineOutcome(fen, line, side, maxPlies).swing;

export function undevelopedMinors(chess: Chess, color: Color): Placed[] {
  const homes: Record<string, PieceSymbol> =
    color === "w" ? { b1: "n", g1: "n", c1: "b", f1: "b" } : { b8: "n", g8: "n", c8: "b", f8: "b" };
  return piecesOf(chess, color).filter((p) => homes[p.square] === p.type);
}

export type Phase = "opening" | "middlegame" | "endgame";

export function gamePhase(chess: Chess): Phase {
  const heavy = piecesOf(chess).filter((p) => p.type !== "p" && p.type !== "k");
  const total = heavy.reduce((sum, p) => sum + VALUE[p.type], 0);
  if (total <= 26) return "endgame";
  const undeveloped = undevelopedMinors(chess, "w").length + undevelopedMinors(chess, "b").length;
  return chess.moveNumber() <= 12 && undeveloped >= 2 ? "opening" : "middlegame";
}
