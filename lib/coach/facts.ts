import { Chess, type Color, type Square } from "chess.js";
import { moveFromUci, spokenMove } from "../chess/notation";
import { other, PIECE, plural, VALUE } from "../chess/pieces";
import {
  gamePhase,
  hangingPieces,
  lineOutcome,
  lineSwing,
  moveMotifs,
  piecesOf,
  undevelopedMinors,
  withTurn,
  type LineOutcome,
  type MoveMotifs,
  type Phase,
  type Placed,
} from "../chess/tactics";
import type { MoveClass } from "../engine/classify";
import { expectedPoints } from "../engine/score";
import type { Analysis } from "../engine/uci";

export type SquareArrow = { from: string; to: string; kind: "threat" | "idea" | "hint" };

/** Всё, что тренер знает о ходе. Каждая строка в notes проверена движком и правилами. */
export type TurnFacts = {
  phase: Phase;
  moveNumber: number;
  playerColor: Color;
  opening: string | null;
  board: string;
  evaluation: string;
  player: { move: string; cls: MoveClass; notes: string[]; better: string | null } | null;
  coach: { move: string; notes: string[]; threat: string | null } | null;
  /** Тренер остановил партию и не должен называть лучший ход. */
  paused: boolean;
  secret: { piece: string; to: string } | null;
};

const cap = (text: string): string => text[0].toUpperCase() + text.slice(1);
const at = (p: Placed, form: "nom" | "acc" | "gen" = "nom"): string => `${PIECE[p.type][form]} ${p.square}`;

function listPieces(pieces: Placed[], form: "nom" | "acc" = "acc"): string {
  const names = pieces.map((p) => at(p, form));
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} и ${names.at(-1)}`;
}

/** Что именно выиграно в варианте. Называем фигуры, только когда размен прозрачен. */
export function gainWords({ won, lost }: Pick<LineOutcome, "won" | "lost">): string {
  const names = won.map((type) => PIECE[type].acc);
  if (lost.length === 0 && names.length === 1) return names[0];
  if (lost.length === 0 && names.length === 2 && won[0] !== won[1]) return names.join(" и ");
  if (lost.length === 1 && names.length === 1) return `${names[0]} за ${PIECE[lost[0]].acc}`;
  return "материал";
}

export function mateWords(n: number): string {
  const count = Math.abs(n);
  return `мат в ${count} ${plural(count, "ход", "хода", "ходов")}`;
}

export function describeBoard(fen: string): string {
  const chess = new Chess(fen);
  const order = ["k", "q", "r", "b", "n", "p"] as const;
  const side = (color: Color) => {
    const pieces = piecesOf(chess, color);
    return order
      .map((type) => {
        const squares = pieces.filter((p) => p.type === type).map((p) => p.square);
        return squares.length ? `${PIECE[type].nom}: ${squares.join(", ")}` : null;
      })
      .filter(Boolean)
      .join("; ");
  };
  return `Белые — ${side("w")}. Чёрные — ${side("b")}. Ход ${chess.turn() === "w" ? "белых" : "чёрных"}.`;
}

export function evaluationWords(playerPoints: number): string {
  if (playerPoints >= 0.93) return "у ученика выигранная позиция";
  if (playerPoints >= 0.72) return "у ученика заметное преимущество";
  if (playerPoints >= 0.57) return "у ученика немного лучше";
  if (playerPoints > 0.43) return "примерно равно";
  if (playerPoints > 0.28) return "у тренера немного лучше";
  if (playerPoints > 0.07) return "у тренера заметное преимущество";
  return "у тренера выигранная позиция";
}

/** Что полезного делает ход. Самое важное первым. */
export function moveNotes(m: MoveMotifs): string[] {
  const { move } = m;
  const mover: Placed = { type: move.promotion ?? move.piece, color: move.color, square: move.to };
  const notes: string[] = [];
  if (m.mate) return ["Это мат!"];
  if (m.promotes) notes.push(`Пешка превращается в ${PIECE[move.promotion!].acc}.`);
  if (m.fork.length) notes.push(`${cap(at(mover))} нападает сразу на ${listPieces(m.fork)}: это вилка.`);
  if (m.skewer) {
    notes.push(
      `Это сквозной удар: ${at(m.skewer.front)} уйдёт, и под боем останется ${at(m.skewer.behind)}.`,
    );
  }
  if (move.captured) {
    const victim = PIECE[move.captured].acc;
    if (m.captureGain >= VALUE[move.captured]) notes.push(`Взятие выигрывает ${victim}: забрать обратно нельзя.`);
    else if (m.captureGain > 0) {
      // Соперник забирает обратно ровно ту фигуру, которая взяла.
      const even = VALUE[move.captured] - m.captureGain === VALUE[mover.type];
      notes.push(even ? `Размен выгоден: ${victim} за ${PIECE[mover.type].acc}.` : "Размен выгоден: ход выигрывает материал.");
    }
    else if (m.captureGain === 0) notes.push("Это равный размен.");
  }
  if (m.sacrifice >= 2) notes.push(`Это жертва: ${at(mover)} под боем, но взамен появляется атака.`);
  if (m.discovered.length) notes.push(`Открылась линия, и теперь под боем ${listPieces(m.discovered, "nom")}.`);
  if (m.pin) {
    const pinned = PIECE[m.pin.front.type];
    notes.push(
      `${cap(at(mover))} связывает ${at(m.pin.front, "acc")}: за ${pinned.fem ? "ней" : "ним"} стоит ${at(m.pin.behind)}.`,
    );
  }
  if (m.rescues) {
    const moved = m.rescues.square === move.from;
    const saved = PIECE[m.rescues.type].nom;
    notes.push(moved ? `${cap(saved)} уходит из-под боя.` : `Теперь ${saved} ${m.rescues.square} в безопасности.`);
  }
  if (m.attacks && !m.fork.length && m.attacks.square !== m.pin?.front.square) {
    notes.push(`Ход нападает на ${at(m.attacks, "acc")}.`);
  }
  if (m.castles) notes.push("Король спрятан, а ладья вступает в игру.");
  if (m.develops) notes.push(`${cap(PIECE[move.piece].nom)} выходит в игру.`);
  if (m.center) notes.push("Пешка борется за центр.");
  if (m.check && notes.length === 0) notes.push("Шах заставляет отвечать сразу.");
  return notes;
}

export type Mistake = { notes: string[]; refutation: SquareArrow | null };

/** Почему ход плохой. Лучший ход здесь не называем. */
export function explainMistake(fenBefore: string, uci: string, before: Analysis, after: Analysis): Mistake {
  const move = moveFromUci(fenBefore, uci)!;
  const us = move.color;
  const them = other(us);
  const fenAfter = move.after;
  const notes: string[] = [];
  const reply = after.lines[0];
  let refutation: SquareArrow | null = null;

  if (reply?.pv.length) {
    const replyMove = moveFromUci(fenAfter, reply.pv[0])!;
    const arrow: SquareArrow = { from: replyMove.from, to: replyMove.to, kind: "threat" };
    const motifs = moveMotifs(fenAfter, reply.pv[0])!;
    const outcome = lineOutcome(fenAfter, reply.pv, them);
    const { swing } = outcome;
    const answer = `Я отвечу: ${spokenMove(replyMove)}${motifs.check ? " с шахом" : ""}`;
    if (reply.mate !== null && reply.mate > 0) {
      notes.push(`Теперь у меня есть ${mateWords(reply.mate)}.`);
      refutation = arrow;
    } else if (replyMove.captured && motifs.captureGain >= 1 && swing >= 1) {
      const victim = PIECE[replyMove.captured];
      const name = `${victim.nom} ${replyMove.to}`;
      const it = victim.fem ? "её" : "его";
      const byWhom = PIECE[replyMove.piece].ins;
      const wasHanging = hangingPieces(fenBefore, us).some((p) => p.square === replyMove.to);
      const undefended = new Chess(fenAfter).attackers(replyMove.to, us).length === 0;
      if (move.to === replyMove.to) {
        notes.push(`${cap(name)} попадает под бой: я могу забрать ${it} ${byWhom}.`);
      } else if (wasHanging) {
        notes.push(`${cap(name)} под боем, и этот ход ${it} не спасает: я могу взять ${it} ${byWhom}.`);
      } else if (undefended) {
        notes.push(`После этого хода ${name} остаётся без защиты: я могу забрать ${it} ${byWhom}.`);
      } else {
        notes.push(`После этого хода я выигрываю материал: забираю ${victim.acc} ${replyMove.to} ${byWhom}.`);
      }
      refutation = arrow;
    } else if (motifs.fork.length && swing >= 1) {
      notes.push(
        `У меня появляется вилка: ${PIECE[replyMove.piece].nom} на ${replyMove.to} нападёт сразу на ${listPieces(motifs.fork)}.`,
      );
      refutation = arrow;
    } else if (motifs.skewer && swing >= 2) {
      notes.push(
        `Твои ${at(motifs.skewer.front)} и ${at(motifs.skewer.behind)} стоят на одной линии, и я могу ударить сквозь них.`,
      );
      refutation = arrow;
    } else if (motifs.pin && swing >= 2) {
      notes.push(`Я могу связать ${at(motifs.pin.front, "acc")} и потом выиграть материал.`);
      refutation = arrow;
    } else if (outcome.promotes) {
      notes.push(`${answer}, и моя пешка пройдёт в ферзи.`);
      refutation = arrow;
    } else if (motifs.discovered.length && swing >= 2) {
      notes.push(`${answer}. Откроется линия, и под боем ${motifs.discovered.length > 1 ? "окажутся" : "окажется"} ${listPieces(motifs.discovered, "nom")}.`);
      refutation = arrow;
    } else if (swing >= 2) {
      notes.push(`${answer}, и потом выиграю ${gainWords(outcome)}.`);
      refutation = arrow;
    }
  }

  const best = before.lines[0];
  if (best?.pv.length && best.pv[0] !== uci) {
    const chance = lineOutcome(fenBefore, best.pv, us);
    const bestMotifs = moveMotifs(fenBefore, best.pv[0])!;
    const takes = bestMotifs.move.captured && bestMotifs.captureGain >= 1 && chance.swing >= 1;
    if (best.mate !== null && best.mate > 0) notes.push(`В этой позиции был ${mateWords(best.mate)}.`);
    else if (takes && move.captured && move.to === bestMotifs.move.to) notes.push("Забрать здесь стоило по-другому.");
    else if (takes) notes.push(move.captured ? "Выгоднее было забрать другую мою фигуру." : "Одну из моих фигур можно было выгодно забрать.");
    else if (chance.promotes) notes.push("Здесь твоя пешка могла пройти в ферзи.");
    else if (chance.swing >= 2) notes.push(`Здесь можно было выиграть ${gainWords(chance)}.`);
    else if (notes.length === 0 && hangingPieces(fenBefore, us).some((p) => p.gain >= 2)) {
      notes.push("Одна из твоих фигур была под боем, и ей нужна помощь.");
    }
  }

  if (notes.length === 0) {
    const chess = new Chess(fenBefore);
    const played = moveMotifs(fenBefore, uci)!;
    const waiting = undevelopedMinors(chess, us).length;
    const rights = chess.getCastlingRights(us);
    if (gamePhase(chess) === "opening" && waiting >= 2 && !played.develops && !played.castles) {
      notes.push(`Ход теряет время: ${waiting} ${plural(waiting, "фигура", "фигуры", "фигур")} ещё не ${waiting === 1 ? "вышла" : "вышли"} в игру.`);
    } else if ((rights.k || rights.q) && !played.castles && gamePhase(chess) !== "endgame") {
      notes.push("Король всё ещё в центре. Пора подумать о рокировке.");
    } else if (reply?.pv.length) {
      const points = expectedPoints(reply);
      const result = points >= 0.93 ? "у меня выигранная позиция" : points >= 0.72 ? "у меня заметное преимущество" : points >= 0.57 ? "мне играть легче" : "твоё преимущество уменьшится";
      notes.push(`Мой сильный ответ: ${spokenMove(moveFromUci(fenAfter, reply.pv[0])!)}. После него ${result}.`);
    } else {
      notes.push("Этот ход упускает часть твоих шансов.");
    }
  }
  return { notes, refutation };
}

export type Threat = { text: string; arrow: SquareArrow };

/** Чем грозит тренер: что он сделал бы, если бы мог пойти ещё раз. */
export function threatPosition(fen: string): string | null {
  const chess = new Chess(fen);
  if (chess.isCheck() || chess.isGameOver()) return null;
  const flipped = withTurn(fen, other(chess.turn()));
  return flipped && !flipped.isGameOver() ? flipped.fen() : null;
}

export function describeThreat(fen: string, analysis: Analysis): Threat | null {
  const line = analysis.lines[0];
  if (!line?.pv.length) return null;
  const move = moveFromUci(fen, line.pv[0]);
  const motifs = move && moveMotifs(fen, line.pv[0]);
  if (!move || !motifs) return null;
  const arrow: SquareArrow = { from: move.from, to: move.to, kind: "threat" };
  if (line.mate !== null && line.mate > 0 && line.mate <= 3) {
    return { text: `Я угрожаю поставить ${mateWords(line.mate)}.`, arrow };
  }
  if (lineSwing(fen, line.pv, move.color) < 2) return null;
  if (motifs.captureGain >= 2) {
    return { text: `Я угрожаю забрать ${PIECE[move.captured!].acc} ${move.to}.`, arrow };
  }
  if (motifs.fork.length) {
    return { text: `Я готовлю вилку: ${spokenMove(move)} с нападением на ${listPieces(motifs.fork)}.`, arrow };
  }
  return null;
}

export type FactsInput = {
  fen: string;
  playerColor: Color;
  opening: string | null;
  /** Шансы игрока в текущей позиции. */
  playerPoints: number;
  player?: {
    fenBefore: string;
    uci: string;
    cls: MoveClass;
    before: Analysis;
    mistake: Mistake | null;
  };
  coach?: { fenBefore: string; uci: string; threat: Threat | null };
  paused: boolean;
};

export function buildFacts(input: FactsInput): TurnFacts {
  const chess = new Chess(input.fen);
  let player: TurnFacts["player"] = null;
  let secret: TurnFacts["secret"] = null;
  if (input.player) {
    const { fenBefore, uci, cls, before, mistake } = input.player;
    const move = moveFromUci(fenBefore, uci)!;
    const best = before.lines[0]?.pv[0] ? moveFromUci(fenBefore, before.lines[0].pv[0]) : null;
    const differs = best !== null && best.san !== move.san;
    player = {
      move: spokenMove(move),
      cls,
      notes: mistake?.notes ?? moveNotes(moveMotifs(fenBefore, uci)!),
      better: differs && cls === "inaccuracy" ? spokenMove(best) : null,
    };
    if (input.paused && differs) secret = { piece: best.piece, to: best.to };
  }
  return {
    phase: gamePhase(chess),
    moveNumber: chess.moveNumber(),
    playerColor: input.playerColor,
    opening: input.opening,
    board: describeBoard(input.fen),
    evaluation: evaluationWords(input.playerPoints),
    player,
    coach: input.coach
      ? {
          move: spokenMove(moveFromUci(input.coach.fenBefore, input.coach.uci)!),
          notes: moveNotes(moveMotifs(input.coach.fenBefore, input.coach.uci)!),
          threat: input.coach.threat?.text ?? null,
        }
      : null,
    paused: input.paused,
    secret,
  };
}

export const pointsFor = (color: Color, turn: Color, analysis: Analysis): number => {
  const line = analysis.lines[0];
  if (!line) return 0.5;
  const points = expectedPoints(line);
  return color === turn ? points : 1 - points;
};

export type { Square };
