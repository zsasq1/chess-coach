/**
 * Проверка силы соперника: уровни играют между собой.
 * npm run calibrate             — все соседние пары параллельно
 * npm run calibrate -- 600 800  — одна пара
 */
import { spawn } from "node:child_process";
import { Chess } from "chess.js";
import { chooseOpponentMove } from "../lib/engine/opponent.ts";
import { nodeEngine } from "./node-engine.ts";

const LIMIT_MS = 35_000;
const [a, b] = process.argv.slice(2).map(Number);

if (!a || !b) {
  const pairs = [[400, 600], [600, 800], [800, 1000], [1000, 1200], [1200, 1400], [1000, 1400]];
  await Promise.all(
    pairs.map(
      ([x, y]) =>
        new Promise((done) => {
          spawn("npx", ["tsx", "scripts/calibrate.mts", String(x), String(y)], { stdio: "inherit" }).on("exit", done);
        }),
    ),
  );
  process.exit(0);
}

const engine = await nodeEngine();
const started = Date.now();
let score = 0;
let games = 0;
let plies = 0;
while (games < 40 && Date.now() - started < LIMIT_MS) {
  const chess = new Chess();
  const strongIsWhite = games % 2 === 0;
  // Два случайных полухода, чтобы партии не повторялись.
  for (let i = 0; i < 2; i++) {
    const moves = chess.moves();
    chess.move(moves[Math.floor(Math.random() * moves.length)]);
  }
  while (!chess.isGameOver() && chess.moveNumber() < 70) {
    const strong = (chess.turn() === "w") === strongIsWhite;
    const uci = await chooseOpponentMove(engine, chess.fen(), strong ? b : a);
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    plies++;
  }
  if (chess.isCheckmate()) score += (chess.turn() === "b") === strongIsWhite ? 1 : 0;
  else if (chess.isGameOver()) score += 0.5;
  else {
    // Долгая партия: победителя определяет оценка движка.
    const [line] = (await engine.analyse(chess.fen(), { depth: 12 })).lines;
    const cp = (line.mate !== null ? Math.sign(line.mate) * 9999 : line.cp!) * (chess.turn() === "w" ? 1 : -1);
    score += Math.abs(cp) < 150 ? 0.5 : cp > 0 === strongIsWhite ? 1 : 0;
  }
  games++;
}
const rate = score / games;
const diff = rate <= 0 || rate >= 1 ? "за пределами шкалы" : `${Math.round(-400 * Math.log10(1 / rate - 1))} очков`;
console.log(
  `${b} против ${a}: ${score} из ${games} (${Math.round(rate * 100)}%), разница ${diff}, ${Math.round((Date.now() - started) / plies)} мс на ход`,
);
process.exit(0);
