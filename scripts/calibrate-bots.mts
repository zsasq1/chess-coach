/**
 * Порядок силы ботов: соседи по списку играют между собой в четырёх процессах.
 * npm run calibrate:bots                  — все соседние пары, около минуты
 * npm run calibrate:bots -- 300           — то же, но 300 секунд
 * npm run calibrate:bots -- 60 sonya 700  — одна пара. Число вместо имени — обычный тренер этого уровня
 * npm run calibrate:bots -- 20 sonya 700 show — ещё и ходы партий
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { COURSES } from "../data/openings.ts";
import { BOTS, botOf } from "../lib/bots/index.ts";
import { chooseBotMove } from "../lib/bots/play.ts";
import { parseUci } from "../lib/chess/notation.ts";
import { createBook } from "../lib/chess/openings.ts";
import { chooseOpponentMove } from "../lib/engine/opponent.ts";
import { nodeEngine } from "./node-engine.ts";

const PARALLEL = 4;
type Result = { weak: string; strong: string; points: number; ms: [number, number]; plies: [number, number] };

const [seconds = "60", first, second, show, worker] = process.argv.slice(2);
const pairs = first ? [[first, second]] : BOTS.slice(1).map((bot, i) => [BOTS[i].id, bot.id]);

if (!worker) {
  const results: Result[] = [];
  const run = (n: number) =>
    new Promise((done) => {
      const child = spawn("npx", ["tsx", "scripts/calibrate-bots.mts", seconds, first ?? "", second ?? "", show ?? "", String(n)], { stdio: ["ignore", "pipe", "inherit"] });
      let text = "";
      child.stdout.on("data", (part) => (text += part)).on("end", () => {
        for (const row of text.split("\n")) if (row.startsWith("{")) results.push(JSON.parse(row)); else if (row) console.log(row);
        done(null);
      });
    });
  await Promise.all(Array.from({ length: PARALLEL }, (_, n) => run(n)));
  for (const [weak, strong] of pairs) {
    const games = results.filter((r) => r.weak === weak && r.strong === strong);
    if (!games.length) { console.log(`${strong} против ${weak}: ни одной партии, нужно больше времени`); continue; }
    const count = (points: number) => games.filter((r) => r.points === points).length;
    const mean = games.reduce((sum, r) => sum + r.points, 0) / games.length;
    // Погрешность: два стандартных отклонения среднего.
    const error = 2 * Math.sqrt(games.reduce((sum, r) => sum + (r.points - mean) ** 2, 0) / games.length / games.length);
    const pace = (i: 0 | 1) => Math.round(games.reduce((sum, r) => sum + r.ms[i], 0) / games.reduce((sum, r) => sum + r.plies[i], 0));
    console.log(
      `${strong} против ${weak}: партий ${games.length}, +${count(1)} =${count(0.5)} −${count(0)}, ${Math.round(100 * mean)}% ± ${Math.round(100 * error)}, мс на ход ${pace(1)} и ${pace(0)}`,
    );
  }
  process.exit(0);
}

const engine = await nodeEngine();
const book = createBook(JSON.parse(readFileSync("data/openings-book.json", "utf8")), COURSES);
const move = (who: string, fen: string, played: string[]): Promise<string> => {
  const bot = botOf(who);
  const options = { isBook: book.has, gambits: book, played };
  return bot ? chooseBotMove(engine, fen, bot, options) : chooseOpponentMove(engine, fen, Number(who), options);
};
const strength = (who: string): number => botOf(who)?.rating ?? Number(who);

/** Оценка движка за белых. */
async function judge(fen: string): Promise<number> {
  const [line] = (await engine.analyse(fen, { depth: 12, movetime: 300 })).lines;
  return (line.mate !== null ? Math.sign(line.mate) * 9999 : line.cp!) * (fen.includes(" w ") ? 1 : -1);
}

async function play(weak: string, strong: string, strongIsWhite: boolean): Promise<void> {
  const chess = new Chess();
  const played = [DEFAULT_POSITION];
  const ms: [number, number] = [0, 0];
  const plies: [number, number] = [0, 0];
  // Сильные доведут лишнюю ладью до победы и без нас, а слабым её ещё надо реализовать.
  const early = Math.min(strength(weak), strength(strong)) >= 1300;
  let white: number | null = null;
  while (!chess.isGameOver() && white === null) {
    const side = (chess.turn() === "w") === strongIsWhite ? 1 : 0;
    const from = Date.now();
    const uci = await move(side ? strong : weak, chess.fen(), played);
    ms[side] += Date.now() - from;
    plies[side]++;
    chess.move(parseUci(uci));
    played.push(chess.fen());
    if (chess.isGameOver() || chess.turn() === "b") continue;
    const last = chess.moveNumber() >= 80;
    if (last || (early && chess.moveNumber() % 5 === 0)) {
      const cp = await judge(chess.fen());
      if (Math.abs(cp) > 700) white = cp > 0 ? 1 : 0;
      else if (last) white = Math.abs(cp) < 150 ? 0.5 : cp > 0 ? 1 : 0;
    }
  }
  white ??= chess.isCheckmate() ? (chess.turn() === "b" ? 1 : 0) : 0.5;
  const result: Result = { weak, strong, points: strongIsWhite ? white : 1 - white, ms, plies };
  if (show) console.log(`${strongIsWhite ? strong : weak} — ${strongIsWhite ? weak : strong}, белые набрали ${white}: ${chess.pgn().replace(/\[.*?\]\s*/g, "").replaceAll("\n", " ")}`);
  console.log(JSON.stringify(result));
}

// Время пар одинаковое: у сильных партии идут в десятки раз дольше, и круг за кругом слабые почти не играли бы.
const share = (Number(seconds) * 1000) / pairs.length;
let left = pairs.length;
const started = Date.now();
for (let i = 0; i < pairs.length; i++) {
  // Каждый процесс начинает со своей пары, цвета чередуются.
  const [weak, strong] = pairs[(i + Number(worker) * 3) % pairs.length];
  const until = started + (Number(seconds) * 1000) - share * --left;
  for (let game = Number(worker); Date.now() < until; game++) await play(weak, strong, game % 2 === 0);
}
process.exit(0);
