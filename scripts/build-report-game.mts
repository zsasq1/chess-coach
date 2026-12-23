/**
 * Образцы оценённых партий для тестов отчёта: tests/fixtures/report-*.json.
 * npx tsx scripts/build-report-game.mts        — оценить все заново
 * npx tsx scripts/build-report-game.mts loss   — только одну
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { createBook, openingOf } from "../lib/chess/openings.ts";
import { gameAccuracy } from "../lib/engine/score.ts";
import { gradeGame } from "../lib/game/grade.ts";
import type { MoveRecord, SavedGame } from "../lib/game/types.ts";
import { nodeEngine } from "./node-engine.ts";

const OPERA = "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#";
const LONG =
  "Nc3 e5 e4 Nf6 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 Nxe5 Nxe4 Nxe4 Qd5 Qh5 Qxe4+ Kd1 Qf5 Qe2 f6 Nxc6+ Qe6 Nd4 Qxe2+ Kxe2 f5 b3 Ra7 c3 h6 Bb2 Rg8 Rae1 b5 Rhf1 Be7 Nc6 Bd6 Kd1+ Kf7 g4 g6 Nxa7 Rh8 f3 Bd7 Bc1 g5 h3 Rd8 Re3 Bc5 h4 Ra8 Re5 c6 Rxc5 Be8 Rh1 Ke7 Rxf5 a5 Rxb5 cxb5 Ke1 h5 Nxb5 Bxb5 hxg5 a4 Rh4 Bd7 Ke2 Bf5 Kf1 Bd7 Ba3+ Kf7 Bb4 Bc8 Ke1 Ra6 f4 axb3 a3 Bxg4 Bc5 Bf5 Ke2 Rc6 Rxh5 Kg8 Bd6 Bg4+ Ke3 Rxd6 Rh4 b2 c4 Rc6 Kd4 b1=Q Rh7 Qe1 Kd5 Qe6+ Kd4 Qd7+ Ke5 Qd6+ Ke4 Rxc4+ Ke3 Qd8 Re7 Qb6+ Kd3 Qb3#";
/** win — короткая победа белыми, loss — та же партия за чёрных, long — длинная победа чёрными с эндшпилем. */
const GAMES = { win: ["w", OPERA], loss: ["b", OPERA], long: ["b", LONG] } as const;

const name = process.argv[2] as keyof typeof GAMES | undefined;
if (!name) {
  await Promise.all(Object.keys(GAMES).map((game) => new Promise((done) => spawn("npx", ["tsx", "scripts/build-report-game.mts", game], { stdio: "inherit" }).on("exit", done))));
  process.exit(0);
}
const [PLAYER, text] = GAMES[name];
const sans = text.split(" ");
const FILE = `tests/fixtures/report-${name}.json`;
const book = createBook(JSON.parse(readFileSync("data/openings-book.json", "utf8")));

const chess = new Chess();
const plain = sans.map((san): MoveRecord => {
  const move = chess.move(san);
  return { uci: move.from + move.to + (move.promotion ?? ""), san, by: move.color === PLAYER ? "player" : "coach", fen: move.after, white: 0.5, score: "0.0" };
});
const moves = await gradeGame({ startFen: DEFAULT_POSITION, moves: plain }, { engine: await nodeEngine(), book });
const won = chess.isCheckmate() ? (chess.turn() === PLAYER ? "loss" : "win") : "draw";
const game: SavedGame = {
  id: `report-${name}`, playerColor: PLAYER, level: 700, startFen: DEFAULT_POSITION, moves, chat: [],
  outcome: won, reason: chess.isCheckmate() ? "Мат." : "Ничья.",
  opening: openingOf(book, [DEFAULT_POSITION, ...moves.map((move) => move.fen)]),
  accuracy: gameAccuracy(moves.filter((move) => move.by === "player").map((move) => move.loss ?? 0)),
  summary: null,
};
writeFileSync(FILE, `${JSON.stringify(game, null, 1)}\n`);
for (const by of ["player", "coach"]) {
  const own = moves.filter((move) => move.by === by);
  console.log(name, by, gameAccuracy(own.map((move) => move.loss ?? 0)), own.map((move) => `${move.san}:${move.cls}`).join(" "));
}
process.exit(0);
