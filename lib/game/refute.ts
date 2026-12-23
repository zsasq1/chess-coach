import type { Move } from "chess.js";
import { toUci } from "../chess/notation";
import type { OpeningBook } from "../chess/openings";
import { punish, type Punishment } from "../coach/facts";
import { isBad, type MoveClass } from "../engine/classify";
import type { Analysis, UciEngine } from "../engine/uci";
import { judgeMove } from "./judge";

/** Для задач и дебютов хватает короткого взгляда: ответ нужен сразу. */
const LOOK = { multiPv: 2, depth: 13, movetime: 700 } as const;
const REPLY = { depth: 13, movetime: 500 } as const;
const NO_BOOK: OpeningBook = { has: () => false, name: () => null };

/** Начать анализ позиции заранее, пока ученик думает. */
export const lookAt = (engine: UciEngine, fen: string, signal?: AbortSignal): Promise<Analysis> => engine.analyse(fen, { ...LOOK, signal });

export type Refutation = Punishment & { cls: MoveClass; /** Ошибка настоящая, а не просто другой ход. */ bad: boolean };

/**
 * Ход ученика вне партии: в задаче или в дебюте. Что ответит тренер и почему ход плохой.
 * secret — задача: не выдавать, что здесь можно было найти. null — ответа нет, партия закончилась самим ходом.
 */
export async function refute({
  engine, move, before, secret, signal,
}: {
  engine: UciEngine;
  move: Move;
  /** Анализ позиции до хода: lookAt. */
  before: Analysis;
  secret?: boolean;
  signal?: AbortSignal;
}): Promise<Refutation | null> {
  const { cls, answer } = await judgeMove({
    engine, fenBefore: move.before, move, before, previous: null, previousPoints: null, book: NO_BOOK, signal, reply: REPLY,
  });
  const after = answer ?? (await engine.analyse(move.after, { ...REPLY, signal }));
  const punishment = punish(move.before, toUci(move), before, after, { missed: cls === "miss", secret });
  return punishment && { ...punishment, cls, bad: isBad(cls) };
}
