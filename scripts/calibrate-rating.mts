/**
 * Рейтинг партии тренера и ботов: уровни играют между собой, ходы оцениваются так же, как в отчёте.
 * npx tsx scripts/calibrate-rating.mts play  — сыграть партии (4 процесса, около 4 минут) и сложить их в /tmp/chess-rating
 * npx tsx scripts/calibrate-rating.mts       — таблица «точность → уровень» по сыгранным партиям для ENGINE в lib/game/rating.ts
 */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { createBook } from "../lib/chess/openings.ts";
import { toUci } from "../lib/chess/notation.ts";
import { chooseOpponentMove } from "../lib/engine/opponent.ts";
import { gradeGame } from "../lib/game/grade.ts";
import { fightAccuracy, gameRating } from "../lib/game/rating.ts";
import type { MoveRecord } from "../lib/game/types.ts";
import { nodeEngine } from "./node-engine.ts";

const DIR = "/tmp/chess-rating";
const MINUTES = 4;
type Played = { white: number; black: number; moves: MoveRecord[] };
const [mode, worker] = process.argv.slice(2);

if (mode === "play" && !worker) {
  mkdirSync(DIR, { recursive: true });
  await Promise.all([1, 2, 3, 4].map((n) => new Promise((done) => spawn("npx", ["tsx", "scripts/calibrate-rating.mts", "play", String(n)], { stdio: "inherit" }).on("exit", done))));
  process.exit(0);
}

if (mode === "play") {
  const engine = await nodeEngine();
  const book = createBook(JSON.parse(readFileSync("data/openings-book.json", "utf8")));
  const until = Date.now() + MINUTES * 60_000;
  const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
  while (Date.now() < until) {
    const white = 400 + 200 * Math.floor(Math.random() * 9);
    // В жизни соперники обычно близки по силе, но не всегда.
    const black = Math.max(400, Math.min(2000, white + pick([-400, -200, 0, 0, 200, 400])));
    const chess = new Chess();
    const moves: MoveRecord[] = [];
    while (!chess.isGameOver() && moves.length < 160) {
      const level = chess.turn() === "w" ? white : black;
      const uci = await chooseOpponentMove(engine, chess.fen(), level, { isBook: book.has });
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      moves.push({ uci: toUci(move), san: move.san, by: move.color === "w" ? "player" : "coach", fen: move.after, white: 0.5, score: "0.0" });
    }
    const graded = await gradeGame({ startFen: DEFAULT_POSITION, moves }, { engine, book });
    appendFileSync(`${DIR}/${worker}.jsonl`, `${JSON.stringify({ white, black, moves: graded } satisfies Played)}\n`);
  }
  process.exit(0);
}

const games = readdirSync(DIR).flatMap((file) => readFileSync(`${DIR}/${file}`, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Played));
// Рейтинг тренера: каждая сторона по очереди за него.
const flipped = (moves: MoveRecord[]) => moves.map((move): MoveRecord => ({ ...move, by: move.by === "player" ? "coach" : "player" }));
const known = games.flatMap(({ white, black, moves }) =>
  ([[white, flipped(moves), "b"], [black, moves, "w"]] as const).flatMap(([level, own, playerColor]) => {
    const [accuracy, rating] = [fightAccuracy(own, "coach", playerColor === "b"), gameRating({ moves: own, level, playerColor }, "coach")];
    return accuracy === null || rating === null ? [] : [{ level, accuracy, rating }];
  }),
);
const at = (list: number[], share: number) => [...list].sort((x, y) => x - y)[Math.min(list.length - 1, Math.floor(share * list.length))];
for (const level of [...new Set(known.map((sample) => sample.level))].sort((x, y) => x - y)) {
  const own = known.filter((sample) => sample.level === level);
  const [accuracy, rating] = [own.map((sample) => sample.accuracy), own.map((sample) => sample.rating)];
  console.log(`${level}: партий ${own.length}, точность ${at(accuracy, 0.5)} (${at(accuracy, 0.25)}–${at(accuracy, 0.75)}), рейтинг ${at(rating, 0.5)} (${at(rating, 0.25)}–${at(rating, 0.75)})`);
}
const errors = known.map((sample) => Math.abs(sample.rating - sample.level));
console.log(`партий ${games.length}; ошибка: половина в пределах ${at(errors, 0.5)}, 80% в пределах ${at(errors, 0.8)}`);
