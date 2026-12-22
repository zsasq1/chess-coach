/**
 * Собирает data/openings-book.json из открытой базы Lichess (CC0):
 * https://github.com/lichess-org/chess-openings
 */
import { mkdir, writeFile } from "node:fs/promises";
import { Chess } from "chess.js";
import { bookHash } from "../lib/chess/hash.ts";
import { positionKey } from "../lib/chess/notation.ts";

const SOURCE = "https://raw.githubusercontent.com/lichess-org/chess-openings/master";
const files = await Promise.all(
  ["a", "b", "c", "d", "e"].map(async (volume) => {
    const response = await fetch(`${SOURCE}/${volume}.tsv`);
    if (!response.ok) throw new Error(`Не удалось скачать ${volume}.tsv: ${response.status}`);
    return response.text();
  }),
);

const names: Record<string, string> = {};
const known = new Set<string>();
for (const row of files.flatMap((file) => file.trim().split("\n").slice(1))) {
  const [, name, pgn] = row.split("\t");
  const chess = new Chess();
  chess.loadPgn(pgn);
  const replay = new Chess();
  for (const san of chess.history()) {
    replay.move(san);
    known.add(bookHash(positionKey(replay.fen())));
  }
  names[bookHash(positionKey(replay.fen()))] = name;
}
const unnamed = [...known].filter((hash) => !(hash in names));
await mkdir("data", { recursive: true });
await writeFile("data/openings-book.json", JSON.stringify({ names, unnamed }));
console.log(`Названий: ${Object.keys(names).length}, промежуточных позиций: ${unnamed.length}`);
