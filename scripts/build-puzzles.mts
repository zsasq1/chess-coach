/**
 * Отбирает задачи для уроков и лестницы разрядов из открытой базы Lichess (CC0): https://database.lichess.org/#puzzles
 * Скачиваются только первые блоки файла (около 9 МБ каждый). На диск они не пишутся.
 *
 * Уже выбранные задачи остаются на месте, добираются только недостающие: на них ссылается сохранённый прогресс.
 * Чтобы выбрать заново, удали файлы в data/lessons или data/puzzles.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { zstdDecompressSync } from "node:zlib";
import { Chess } from "chess.js";
import type { LessonPuzzle } from "../data/lessons";
import type { LevelPuzzle } from "../data/puzzles";
import { themeOf } from "../data/puzzles/themes";
import { LAST_LEVEL, LESSON_STEPS, levelRange, RANK_LEVELS, RANKS, rankOf } from "../lib/game/levels";

const SOURCE = "https://database.lichess.org/lichess_db_puzzle.csv.zst";
const BLOCKS = 3;
const POPULARITY = 85;
/** Трудные задачи решают реже. */
const plays = (rating: number): number => (rating < 1900 ? 300 : 100);
/** Насколько рейтинг задачи может быть неточным. */
const DEVIATION = 95;

const STEP_SIZE = 24;
const LEVEL_SIZE = 20;
/** Каждая ступень и уровень делятся на равные куски рейтинга, чтобы задачи не сбились в одном месте. */
const PARTS = 4;
const TEST_WIDTH = 50;
const TEST_SIZE = 4;

/** plies — сколько ходов может быть в задаче вместе с первым ходом соперника. */
const LESSONS: Record<string, { tag: string; plies: number }> = {
  hanging: { tag: "hangingPiece", plies: 6 },
  fork: { tag: "fork", plies: 6 },
  pin: { tag: "pin", plies: 6 },
  skewer: { tag: "skewer", plies: 6 },
  discovered: { tag: "discoveredAttack", plies: 6 },
  mate1: { tag: "mateIn1", plies: 2 },
  mate2: { tag: "mateIn2", plies: 4 },
  backrank: { tag: "backRankMate", plies: 8 },
  pawns: { tag: "pawnEndgame", plies: 10 },
  rooks: { tag: "rookEndgame", plies: 10 },
};
/** На уровне не больше трёх задач на одну тему, шести матов и пяти эндшпилей. */
const LIMITS = { theme: 3, mate: 6, endgame: 5 };

type Row = { id: string; fen: string; moves: string; rating: number; popularity: number; tags: string[]; plies: number };

async function range(from: number, length: number): Promise<Buffer> {
  const response = await fetch(SOURCE, { headers: { Range: `bytes=${from}-${from + length - 1}` } });
  if (response.status !== 206) throw new Error(`Не удалось открыть базу: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Архив состоит из независимых блоков. Перед каждым стоит служебный кадр
 * на 12 байт (метка 0x184D2A50), в котором записан размер блока.
 */
async function* readLines(): AsyncGenerator<string> {
  let position = 0;
  let rest = "";
  for (let block = 0; block < BLOCKS; block++) {
    const header = await range(position, 12);
    if (header.readUInt32LE(0) !== 0x184d2a50) throw new Error("Формат архива изменился");
    const size = header.readUInt32LE(8);
    const lines = (rest + zstdDecompressSync(await range(position + 12, size)).toString("utf8")).split("\n");
    rest = lines.pop() ?? "";
    console.log(`Блок ${block + 1}: ${lines.length} строк`);
    yield* lines;
    position += 12 + size;
  }
}

const rows: Row[] = [];
for await (const line of readLines()) {
  const [id, fen, moves, ratingText, deviation, popularity, played, tags] = line.split(",");
  const rating = Number(ratingText);
  if (!(rating >= RANKS[0].from) || Number(popularity) < POPULARITY || Number(played) < plays(rating) || Number(deviation) > DEVIATION) continue;
  rows.push({ id, fen, moves, rating, popularity: Number(popularity), tags: tags.split(" "), plies: moves.split(" ").length });
}
// Сначала те, что больше нравятся игрокам. При равенстве порядок не зависит от запуска.
rows.sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id));
console.log(`Подходящих задач: ${rows.length}`);

const used = new Set<string>();

function isLegal({ fen, moves }: Row): boolean {
  const chess = new Chess(fen);
  try {
    for (const uci of moves.split(" ")) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return true;
  } catch {
    return false;
  }
}

const byRating = (a: LessonPuzzle, b: LessonPuzzle): number => a.rating - b.rating || a.id.localeCompare(b.id);

/** Добирает задачи, пока в каждом куске рейтинга не наберётся поровну. */
function fill<T extends LessonPuzzle>(
  kept: T[], span: { from: number; to: number }, size: number, parts: number,
  fits: (row: Row, chosen: T[]) => boolean, make: (row: Row) => T,
): T[] {
  const chosen = [...kept];
  const width = (span.to - span.from) / parts;
  for (let part = 0; part < parts; part++) {
    const from = span.from + width * part;
    const inside = ({ rating }: { rating: number }) => rating >= from && rating < from + width;
    let need = size / parts - chosen.filter(inside).length;
    for (const row of rows) {
      if (need <= 0) break;
      if (!inside(row) || used.has(row.id) || !fits(row, chosen) || !isLegal(row)) continue;
      chosen.push(make(row));
      used.add(row.id);
      need--;
    }
  }
  return chosen.sort(byRating);
}

const load = async <T,>(path: string, empty: T): Promise<T> => (existsSync(path) ? JSON.parse(await readFile(path, "utf8")) : empty);
const list = (items: object[]): string => `[\n${items.map((item) => JSON.stringify(item)).join(",\n")}\n]`;
const span = (items: LessonPuzzle[]): string => `${items.length} задач, рейтинг ${items[0]?.rating}–${items.at(-1)?.rating}`;

await mkdir("data/lessons", { recursive: true });
await mkdir("data/puzzles", { recursive: true });

// Сначала запоминаем все выбранные раньше, чтобы они не попали в два места.
const lessons = new Map<string, LessonPuzzle[]>();
for (const theme of Object.keys(LESSONS)) {
  const kept = (await load<LessonPuzzle[]>(`data/lessons/${theme}.json`, [])).filter(({ rating }) => rating >= LESSON_STEPS[0].from);
  lessons.set(theme, kept);
}
const ranks: LevelPuzzle[][][] = [];
for (let rank = 0; rank < RANKS.length; rank++) {
  ranks.push(await load(`data/puzzles/rank-${rank + 1}.json`, Array.from({ length: RANK_LEVELS }, (): LevelPuzzle[] => [])));
}
let placement = await load<LevelPuzzle[]>("data/puzzles/placement.json", []);
for (const { id } of [...lessons.values(), ...ranks.flat(), placement].flat()) used.add(id);

for (const [theme, { tag, plies }] of Object.entries(LESSONS)) {
  const all = LESSON_STEPS.flatMap((step, i) => {
    const kept = lessons.get(theme)!.filter(({ rating }) => rating >= step.from && rating < step.to);
    const items = fill(kept, step, STEP_SIZE, PARTS, (row) => row.plies <= plies && row.tags.includes(tag),
      ({ id, fen, moves, rating }) => ({ id, fen, moves, rating }));
    console.log(`${theme}, ступень ${i + 1}: ${span(items)}`);
    return items;
  });
  await writeFile(`data/lessons/${theme}.json`, `${list(all)}\n`);
}

const makePuzzle = ({ id, fen, moves, rating, tags }: Row): LevelPuzzle => ({ id, fen, moves, rating, theme: themeOf(tags)! });
const isMate = (theme: string): boolean => /mate/i.test(theme);
const isEndgame = (theme: string): boolean => theme.endsWith("Endgame");

function isVaried(row: Row, chosen: LevelPuzzle[]): boolean {
  const theme = themeOf(row.tags);
  // Метка «последняя горизонталь» бывает и у защиты от мата; называем матом только настоящий.
  if (!theme || (isMate(theme) && !row.tags.includes("mate"))) return false;
  const count = (test: (theme: string) => boolean) => chosen.filter((p) => test(p.theme)).length;
  return (
    count((t) => t === theme) < LIMITS.theme &&
    (!isMate(theme) || count(isMate) < LIMITS.mate) &&
    (!isEndgame(theme) || count(isEndgame) < LIMITS.endgame)
  );
}

for (let level = 0; level <= LAST_LEVEL; level++) {
  const rank = rankOf(level);
  const plies = rank < 2 ? 6 : rank < 5 ? 8 : 10;
  const items = fill(ranks[rank][level % RANK_LEVELS], levelRange(level), LEVEL_SIZE, PARTS, (row, chosen) => row.plies <= plies && isVaried(row, chosen), makePuzzle);
  // Подход — первые десять нерешённых, поэтому обе половины одинаково трудные и обе идут от лёгких к трудным.
  ranks[rank][level % RANK_LEVELS] = [...items.filter((_, i) => i % 2 === 0), ...items.filter((_, i) => i % 2 === 1)];
  console.log(`${RANKS[rank].name}, уровень ${(level % RANK_LEVELS) + 1}: ${span(items)}`);
}
for (const [rank, levels] of ranks.entries()) await writeFile(`data/puzzles/rank-${rank + 1}.json`, `[${levels.map(list).join(",\n")}]\n`);

const lowest = RANKS[0].from;
const highest = RANKS.at(-1)!.to;
for (let from = lowest; from < highest; from += TEST_WIDTH) {
  const step = { from, to: from + TEST_WIDTH };
  const kept = placement.filter(({ rating }) => rating >= step.from && rating < step.to);
  const rest = placement.filter((p) => !kept.includes(p));
  placement = [...rest, ...fill(kept, step, TEST_SIZE, 1, (row, chosen) => row.plies <= 6 && themeOf(row.tags) !== null && !chosen.some((p) => p.theme === themeOf(row.tags)), makePuzzle)];
}
placement.sort(byRating);
await writeFile("data/puzzles/placement.json", `${list(placement)}\n`);
console.log(`Подбор уровня: ${span(placement)}`);
