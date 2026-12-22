/**
 * Отбирает задачи для уроков из открытой базы Lichess (CC0): https://database.lichess.org/#puzzles
 * Скачиваются только первые блоки файла, пока не наберётся достаточно задач.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { zstdDecompressSync } from "node:zlib";
import { Chess } from "chess.js";

const SOURCE = "https://database.lichess.org/lichess_db_puzzle.csv.zst";
const PER_THEME = 150;
const BUCKETS = 10;

type Rule = { tag: string; min: number; max: number; plies: number };
const RULES: Record<string, Rule> = {
  hanging: { tag: "hangingPiece", min: 400, max: 1200, plies: 4 },
  fork: { tag: "fork", min: 400, max: 1300, plies: 6 },
  pin: { tag: "pin", min: 500, max: 1300, plies: 6 },
  skewer: { tag: "skewer", min: 500, max: 1300, plies: 6 },
  discovered: { tag: "discoveredAttack", min: 500, max: 1300, plies: 6 },
  mate1: { tag: "mateIn1", min: 400, max: 1200, plies: 2 },
  mate2: { tag: "mateIn2", min: 400, max: 1300, plies: 4 },
  backrank: { tag: "backRankMate", min: 400, max: 1300, plies: 6 },
  pawns: { tag: "pawnEndgame", min: 500, max: 1300, plies: 8 },
  rooks: { tag: "rookEndgame", min: 500, max: 1300, plies: 8 },
};

type Item = { id: string; fen: string; moves: string; rating: number };
const found = new Map(Object.keys(RULES).map((theme) => [theme, Array.from({ length: BUCKETS }, (): Item[] => [])]));
const used = new Set<string>();
const quota = PER_THEME / BUCKETS;
const full = () => [...found.values()].every((buckets) => buckets.every((bucket) => bucket.length >= quota));

const MAX_BLOCKS = 6;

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
  for (let block = 0; block < MAX_BLOCKS; block++) {
    const header = await range(position, 12);
    if (header.readUInt32LE(0) !== 0x184d2a50) throw new Error("Формат архива изменился");
    const size = header.readUInt32LE(8);
    const text = rest + zstdDecompressSync(await range(position + 12, size)).toString("utf8");
    const rows = text.split("\n");
    rest = rows.pop() ?? "";
    yield* rows;
    console.log(`Блок ${block + 1}: ${rows.length} строк`);
    position += 12 + size;
  }
}

let read = 0;
for await (const line of readLines()) {
  if (read++ === 0) continue;
  const [id, fen, moves, ratingText, , popularity, plays, themes] = line.split(",");
  const rating = Number(ratingText);
  if (rating > 1300 || rating < 400 || Number(popularity) < 85 || Number(plays) < 300) continue;
  const tags = themes.split(" ");
  const count = moves.split(" ").length;
  for (const [theme, rule] of Object.entries(RULES)) {
    if (used.has(id) || !tags.includes(rule.tag) || rating < rule.min || rating > rule.max || count > rule.plies) continue;
    const bucket = Math.min(BUCKETS - 1, Math.floor(((rating - rule.min) / (rule.max - rule.min)) * BUCKETS));
    const list = found.get(theme)![bucket];
    if (list.length >= quota) continue;
    const chess = new Chess(fen);
    for (const uci of moves.split(" ")) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    list.push({ id, fen, moves, rating });
    used.add(id);
  }
  if (read % 20_000 === 0 && full()) break;
}

await mkdir("data/lessons", { recursive: true });
for (const [theme, buckets] of found) {
  const items = buckets.flat().sort((a, b) => a.rating - b.rating);
  await writeFile(`data/lessons/${theme}.json`, `[\n${items.map((item) => JSON.stringify(item)).join(",\n")}\n]\n`);
  console.log(`${theme}: ${items.length} задач, рейтинг ${items[0]?.rating}–${items.at(-1)?.rating}`);
}
console.log(`Просмотрено строк: ${read}`);
