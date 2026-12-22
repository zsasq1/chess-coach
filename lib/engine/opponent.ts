import { Chess } from "chess.js";
import { positionKey, toUci } from "../chess/notation";
import { expectedPoints } from "./score";
import type { EngineLine, UciEngine } from "./uci";

export const MIN_LEVEL = 400;
export const MAX_LEVEL = 2000;
export const LEVEL_STEP = 100;

/** Ниже этого уровня собственная настройка Stockfish не работает (минимум 1320). */
const NATIVE_FROM = 1400;

type Weakness = {
  depth: number;
  /** Чем больше, тем чаще выбирается ход слабее лучшего. */
  temperature: number;
  /** Вероятность не заметить лучший ход. */
  oversight: number;
};

/** Подобрано игрой уровней между собой: npm run calibrate. */
export function weaknessFor(level: number): Weakness {
  const t = Math.max(0, Math.min(1, (level - MIN_LEVEL) / (NATIVE_FROM - MIN_LEVEL)));
  return {
    depth: Math.round(3 + 3 * t),
    temperature: 0.28 * (0.13 ** t),
    oversight: 0.45 * (1 - t) + 0.12,
  };
}

/**
 * Ценность хода для слабого соперника. Одних шансов на победу мало: при лишнем ферзе
 * они у всех ходов около 1, и соперник ходил бы наугад. Поэтому учитываем и запас материала.
 */
function appeal(line: EngineLine): number {
  if (line.mate !== null) return line.mate > 0 ? 1 : 0;
  return (expectedPoints(line) + 1 / (1 + Math.exp(-(line.cp ?? 0) / 800))) / 2;
}

export function pickWeakMove(lines: EngineLine[], weakness: Weakness, random: () => number = Math.random): string {
  let candidates = lines.map((line) => ({ uci: line.pv[0], points: appeal(line) }));
  const best = Math.max(...candidates.map((c) => c.points));
  if (candidates.length > 1 && random() < weakness.oversight) {
    // Лучший ход «не замечен», но выбираем всё равно среди разумных.
    candidates = candidates.filter((c, index) => index !== 0);
  }
  const weights = candidates.map((c) => Math.exp((c.points - best) / weakness.temperature));
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return candidates[0].uci;
  let roll = random() * total;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return candidates[i].uci;
  }
  return candidates[candidates.length - 1].uci;
}

type ChooseOptions = {
  signal?: AbortSignal;
  random?: () => number;
  /** Позиция встречается в базе дебютов. */
  isBook?: (fen: string) => boolean;
};

export async function chooseOpponentMove(
  engine: UciEngine,
  fen: string,
  level: number,
  { signal, random = Math.random, isBook }: ChooseOptions = {},
): Promise<string> {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) throw new Error("В этой позиции нет ходов");
  if (legal.length === 1) return toUci(legal[0]);

  if (isBook && chess.moveNumber() <= 6) {
    const lines = (await engine.analyse(fen, { multiPv: 8, depth: 9, movetime: 400, signal })).lines;
    const top = expectedPoints(lines[0]);
    const known = lines.filter((line) => {
      if (top - expectedPoints(line) > 0.05) return false;
      const next = new Chess(fen);
      next.move({ from: line.pv[0].slice(0, 2), to: line.pv[0].slice(2, 4), promotion: line.pv[0][4] });
      return isBook(positionKey(next.fen()));
    });
    if (known.length) return known[Math.floor(random() * known.length)].pv[0];
  }

  if (level >= NATIVE_FROM) {
    const result = await engine.analyse(fen, { elo: level, movetime: 350, depth: 12, signal });
    return result.best ?? toUci(legal[0]);
  }
  const weakness = weaknessFor(level);
  const { lines } = await engine.analyse(fen, {
    multiPv: Math.min(legal.length, 40),
    depth: weakness.depth,
    movetime: 600,
    signal,
  });
  return lines.length ? pickWeakMove(lines, weakness, random) : toUci(legal[0]);
}
