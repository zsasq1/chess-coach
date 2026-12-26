import { Chess } from "chess.js";
import { moveFromUci, positionKey, toUci } from "../chess/notation";
import { other } from "../chess/pieces";
import { material, offersPawn, piecesOf } from "../chess/tactics";
import type { OpeningBook } from "../chess/openings";
import type { Style } from "../game/styles";
import { expectedPoints } from "./score";
import { LIMIT, liking } from "./style";
import type { EngineLine, UciEngine } from "./uci";

export const MIN_LEVEL = 400;
export const MAX_LEVEL = 2000;
export const LEVEL_STEP = 100;

/** Ниже этого уровня собственная настройка Stockfish не работает (минимум 1320). */
const NATIVE_FROM = 1400;

/** С этого уровня движок играет без ограничения силы. Такой соперник есть только среди ботов. */
const FULL_FROM = 3000;

type Weakness = {
  depth?: number;
  /** Чем больше, тем чаще выбирается ход слабее лучшего. */
  temperature: number;
  /** Вероятность не заметить лучший ход. */
  oversight: number;
};

/** В дебюте характер выбирает среди хороших ходов: на любом уровне одинаково. */
const OPENING: Weakness = { temperature: 0.03, oversight: 0 };

/** Насколько любимый ход может быть лучше хода, который выбрал бы уровень. Больше — тренер с характером играл бы сильнее обычного. */
const SLIP: Record<Style, number> = { normal: 0, attack: 0.06, greedy: 0.04, gambit: 0.06 };

/** За любимый ход не отдают больше двух с половиной пешек. В проигранной позиции шансы почти не меняются, и одного потолка в шансах мало. */
const MAX_DROP = 250;

/** Подобрано игрой уровней между собой: npm run calibrate. Ниже MIN_LEVEL играют только боты. */
export function weaknessFor(level: number): Weakness {
  const t = Math.min(1, (level - MIN_LEVEL) / (NATIVE_FROM - MIN_LEVEL));
  return {
    depth: Math.max(1, Math.round(3 + 3 * t)),
    temperature: 0.28 * (0.13 ** t),
    oversight: 0.45 * (1 - t) + 0.12,
  };
}

/**
 * Ценность хода для слабого соперника. Одних шансов на победу мало: при лишнем ферзе
 * они у всех ходов около 1, и соперник ходил бы наугад. Поэтому учитываем и запас материала.
 */
export function appeal(line: EngineLine): number {
  if (line.mate !== null) return line.mate > 0 ? 1 : 0;
  return (expectedPoints(line) + 1 / (1 + Math.exp(-(line.cp ?? 0) / 800))) / 2;
}

/** extra — прибавка характера: насколько ход ему по душе, если он хуже лучшего на loss. */
export function pickWeakMove(
  lines: EngineLine[],
  weakness: Weakness,
  random: () => number = Math.random,
  extra: (uci: string, loss: number) => number = () => 0,
): string {
  let candidates = lines.map((line) => ({ uci: line.pv[0], points: appeal(line) }));
  const best = Math.max(...candidates.map((c) => c.points));
  if (candidates.length > 1 && random() < weakness.oversight) {
    // Лучший ход «не замечен», но выбираем всё равно среди разумных.
    candidates = candidates.filter((c, index) => index !== 0);
  }
  const weights = candidates.map((c) => Math.exp((c.points - best) / weakness.temperature + extra(c.uci, best - c.points)));
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return candidates[0].uci;
  let roll = random() * total;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return candidates[i].uci;
  }
  return candidates[candidates.length - 1].uci;
}

/** Как часто соперник такой силы видит простой мат. С уровня 1300 всегда. */
export const seesMate = (level: number): number => Math.min(1, 0.5 + level / 2600);

/** Мат в один ход, если соперник такой силы его заметил. Настройка силы движка ставит его в ряд с любым другим выигрышем и часто проходит мимо. */
export const spotMate = (chess: Chess, level: number, random: () => number): string | null => {
  const mate = chess.moves({ verbose: true }).find(({ san }) => san.endsWith("#"));
  return mate && random() < seesMate(level) ? toUci(mate) : null;
};

/** У соперника остался один король. */
export const isBareKing = (chess: Chess): boolean => piecesOf(chess, other(chess.turn())).length === 1;

export type ChooseOptions = {
  signal?: AbortSignal;
  random?: () => number;
  /** Позиция встречается в базе дебютов. */
  isBook?: (fen: string) => boolean;
  style?: Style;
  /** Гамбиты из базы: нужны только гамбитёру. */
  gambits?: Pick<OpeningBook, "gambits" | "isGambit">;
  /** Позиции этой партии. С характером тренер их не повторяет: иначе атака сводится к вечному шаху. */
  played?: string[];
};

export async function chooseOpponentMove(
  engine: UciEngine,
  fen: string,
  level: number,
  { signal, random = Math.random, isBook, style = "normal", gambits, played }: ChooseOptions = {},
): Promise<string> {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) throw new Error("В этой позиции нет ходов");
  if (legal.length === 1) return toUci(legal[0]);
  const mate = spotMate(chess, level, random);
  if (mate) return mate;

  // Загнать короля в угол — техника, её учат первой. Иначе лишний ферзь гонял бы его пятьдесят ходов до ничьей.
  if (isBareKing(chess) && random() < seesMate(level)) {
    const { best } = await engine.analyse(fen, { depth: 16, movetime: 400, signal });
    if (best) return best;
  }

  if (style !== "normal") return chooseStyledMove(engine, chess, level, style, { signal, random, isBook, gambits, played });

  if (isBook && chess.moveNumber() <= 6) {
    const lines = (await engine.analyse(fen, { multiPv: 8, depth: 9, movetime: 400, signal })).lines;
    const top = expectedPoints(lines[0]);
    const known = lines.filter((line) => {
      // В полную силу и дебют играют точнее.
      if (top - expectedPoints(line) > (level >= FULL_FROM ? 0.015 : 0.05)) return false;
      const next = new Chess(fen);
      next.move({ from: line.pv[0].slice(0, 2), to: line.pv[0].slice(2, 4), promotion: line.pv[0][4] });
      return isBook(positionKey(next.fen()));
    });
    if (known.length) return known[Math.floor(random() * known.length)].pv[0];
  }

  if (level >= NATIVE_FROM) {
    const result = await engine.analyse(fen, level >= FULL_FROM ? { movetime: 800, signal } : { elo: level, movetime: 350, depth: 12, signal });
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

/** Выбор хода с характером: те же ходы и та же слабость, но любимые ходы притягательнее. */
async function chooseStyledMove(
  engine: UciEngine,
  chess: Chess,
  level: number,
  style: Style,
  { signal, random = Math.random, isBook, gambits, played = [] }: ChooseOptions,
): Promise<string> {
  const fen = chess.fen();
  /** Запасной ход, если движок не вернул ни одного варианта. */
  const spare = toUci(chess.moves({ verbose: true })[0]);
  const seen = new Set(played.map(positionKey));
  const weakness = weaknessFor(level);
  const known = style === "gambit" ? (gambits?.gambits?.(positionKey(fen)) ?? []) : [];
  if (known.length) return known[Math.floor(random() * known.length)];

  /** Любимый ход манит, пока не стоит слишком дорого. Слабый соперник ошибается в цене сильнее. */
  const taste = (uci: string, loss: number, temperature: number): number => {
    if (seen.has(positionKey(moveFromUci(fen, uci)!.after))) return -2;
    const extra = liking(style, fen, uci, temperature);
    return loss > Math.max(LIMIT[style], weakness.temperature) ? Math.min(0, extra) : extra;
  };

  if (isBook && chess.moveNumber() <= 6) {
    const { lines } = await engine.analyse(fen, { multiPv: 24, depth: 9, movetime: 400, signal });
    const top = Math.max(...lines.map(appeal));
    const behind = material(chess, chess.turn()) < material(chess, other(chess.turn()));
    const extras = new Map<string, number>();
    for (const line of lines) {
      const loss = top - appeal(line);
      const move = moveFromUci(fen, line.pv[0])!;
      const key = positionKey(move.after);
      const extra = taste(line.pv[0], loss, OPENING.temperature);
      // Известный гамбит гамбитёру милее всего.
      if (style === "gambit" && loss <= 0.1 && gambits?.isGambit?.(key) && (behind || offersPawn(move))) extras.set(line.pv[0], 5);
      else if (loss <= 0.05 && isBook(key)) extras.set(line.pv[0], extra + 2);
      else if (extra >= 1) extras.set(line.pv[0], extra);
    }
    const fitting = lines.filter(({ pv }) => extras.has(pv[0]));
    if (fitting.length) return pickWeakMove(fitting, OPENING, random, (uci) => extras.get(uci)!);
  }

  // Жадный забирает то, что обычный не заметил бы. Чтобы не стать от этого сильнее, об остальных ходах он думает меньше.
  const temperature = weakness.temperature * (style === "greedy" ? 1 + 8 * weakness.temperature : 1);
  if (level < NATIVE_FROM) {
    const { lines } = await engine.analyse(fen, { multiPv: 40, depth: weakness.depth, movetime: 600, signal });
    return lines.length ? pickWeakMove(lines, { ...weakness, temperature }, random, (uci, loss) => taste(uci, loss, weakness.temperature)) : spare;
  }

  // Собственная настройка Stockfish даёт один ход. Рядом ставим ходы в духе характера: нет таких — играем его.
  const { best } = await engine.analyse(fen, { elo: level, movetime: 350, depth: 12, signal });
  const { lines } = await engine.analyse(fen, { multiPv: 12, depth: 10, movetime: 300, signal });
  const usual = best ?? lines[0]?.pv[0] ?? spare;
  // Вариантов нет или дело дошло до мата: тут не до характера.
  if (!lines.length || lines[0].mate !== null) return usual;
  const top = Math.max(...lines.map(appeal));
  const rated = lines.map((line) => {
    const loss = top - appeal(line);
    const drop = line.mate === null ? lines[0].cp! - line.cp! : Infinity;
    return { uci: line.pv[0], loss, drop, joy: taste(line.pv[0], loss, temperature) };
  });
  // Ход не из лучших двенадцати: он хуже любого из них.
  const own = rated.find(({ uci }) => uci === usual) ?? { loss: Math.max(...rated.map(({ loss }) => loss)), joy: taste(usual, 0, temperature) };
  const repeats = own.joy === -2;
  const bar = repeats ? -2 : Math.max(0, own.joy);
  const worth = ({ joy, loss }: { joy: number; loss: number }) => joy - loss / temperature;
  // Характер не исправляет ошибок уровня: иначе с ним тренер играл бы сильнее, чем обещает число. Но повтору годится любая замена.
  const favourite = rated
    .filter(({ joy, loss, drop }) => joy > bar && (repeats || loss >= own.loss - SLIP[style]) && drop <= MAX_DROP)
    .sort((a, b) => worth(b) - worth(a))[0];
  return favourite && worth(favourite) > bar - own.loss / temperature ? favourite.uci : usual;
}
