/**
 * Характеры тренера против обычной игры того же уровня: сила и повадки.
 * npm run calibrate:styles                      — все характеры на всех уровнях, около 15 минут
 * npm run calibrate:styles -- greedy 900 40     — один характер, 40 партий
 * npm run calibrate:styles -- greedy 900 2 show — ещё и ходы партий
 */
import { spawn } from "node:child_process";
import { Chess, type Move } from "chess.js";
import names from "../data/openings-book.json" with { type: "json" };
import { COURSES } from "../data/openings.ts";
import { moveFromUci, parseUci, positionKey } from "../lib/chess/notation.ts";
import { createBook, openingOf } from "../lib/chess/openings.ts";
import { other, VALUE } from "../lib/chess/pieces.ts";
import { exchangeGain, material, offersPawn } from "../lib/chess/tactics.ts";
import { chooseOpponentMove } from "../lib/engine/opponent.ts";
import { siege } from "../lib/engine/style.ts";
import { STYLES, type Style } from "../lib/game/styles.ts";
import { nodeEngine } from "./node-engine.ts";

/** Обычный отвечает на первый ход, как отвечают люди: по базе он выбирал бы и самые редкие дебюты. */
const USUAL: Record<string, string[]> = { "": ["e2e4", "e2e4", "d2d4"], e2e4: ["e7e5", "e7e5", "e7e5", "c7c5", "e7e6", "d7d5"], d2d4: ["d7d5", "d7d5", "g8f6"] };
const LEVELS = [600, 900, 1200, 1600];
/** Сколько пар считается одновременно. */
const PARALLEL = 4;

const [style, level, count = "60", show] = process.argv.slice(2);

if (!style) {
  const pairs = LEVELS.toReversed().flatMap((level) => STYLES.slice(1).map((style) => [style, String(level)]));
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let pair = pairs.shift(); pair; pair = pairs.shift()) {
        const args = pair;
        await new Promise((done) => spawn("npx", ["tsx", "scripts/calibrate-styles.mts", ...args], { stdio: "inherit" }).on("exit", done));
      }
    }),
  );
  process.exit(0);
}

/** Размен фигур: взявшего заберут обратно. */
const isTrade = ({ captured, color, to, after }: Move): boolean =>
  Boolean(captured && VALUE[captured] >= 3 && exchangeGain(after, to, other(color)) >= VALUE[captured]);

/** Повадки одной стороны за все партии. */
class Habits {
  moves = 0;
  couldTake = 0;
  took = 0;
  couldPawn = 0;
  tookPawn = 0;
  couldCheck = 0;
  checks = 0;
  quiet = 0;
  closer = 0;
  offers = 0;
  couldTrade = 0;
  trades = 0;
  gambits = 0;
  down = 0;
  blunders = 0;

  add(move: Move, legal: Move[]): void {
    this.moves++;
    if (legal.some(({ captured }) => captured)) this.couldTake++;
    if (move.captured) this.took++;
    if (legal.some(({ captured }) => captured === "p")) this.couldPawn++;
    if (move.captured === "p") this.tookPawn++;
    if (legal.some(({ san }) => san.includes("+"))) this.couldCheck++;
    if (move.san.includes("+")) this.checks++;
    if (move.piece !== "k" && move.piece !== "p" && exchangeGain(move.after, move.to, other(move.color)) - (move.captured ? VALUE[move.captured] : 0) >= 2) this.blunders++;
    if (legal.some(isTrade)) this.couldTrade++;
    if (isTrade(move)) this.trades++;
    if (!move.captured && move.piece !== "k") {
      this.quiet++;
      if (siege(new Chess(move.after), move.color) - siege(new Chess(move.before), move.color) > 0.5) this.closer++;
    }
    if (Number(move.before.split(" ")[5]) <= 15 && !move.captured && offersPawn(move)) this.offers++;
  }

  toString(): string {
    const share = (part: number, of: number) => `${Math.round((100 * part) / Math.max(1, of))}%`.padStart(4);
    return [
      `берёт ${share(this.took, this.couldTake)}`,
      `пешку ${share(this.tookPawn, this.couldPawn)}`,
      `меняется ${share(this.trades, this.couldTrade)}`,
      `шахует ${share(this.checks, this.couldCheck)}`,
      `к королю ${share(this.closer, this.quiet)}`,
      `подставил фигур на 100 ходов ${((100 * this.blunders) / this.moves).toFixed(1)}`,
      `подарил пешек к 15-му ходу ${(this.offers / games).toFixed(1)}`,
      `без пешки к 10-му ходу ${share(this.down, games)}`,
      `гамбитов ${share(this.gambits, games)}`,
    ].join(", ");
  }
}

const engine = await nodeEngine();
const book = createBook(names as never, COURSES);
const sides = { styled: new Habits(), normal: new Habits() };
let score = 0;
let games = 0;
let repeated = 0;

while (games < Number(count)) {
  const chess = new Chess();
  const color = games % 2 === 0 ? "w" : "b";
  const fens: string[] = [];
  let lead = 0;
  while (!chess.isGameOver() && chess.moveNumber() < 80) {
    const mine = chess.turn() === color;
    const side = mine ? sides.styled : sides.normal;
    const legal = chess.moves({ verbose: true });
    const usual = mine ? undefined : USUAL[chess.history({ verbose: true }).map(({ from, to }) => from + to).join(" ")];
    const uci = usual?.[Math.floor(Math.random() * usual.length)] ?? await chooseOpponentMove(engine, chess.fen(), Number(level), {
      isBook: book.has, gambits: book, played: fens, style: mine ? (style as Style) : "normal",
    });
    const move = moveFromUci(chess.fen(), uci)!;
    side.add(move, legal);
    chess.move(parseUci(uci));
    fens.push(chess.fen());
    if (chess.moveNumber() === 10 && chess.turn() === "w") lead = material(chess, color) - material(chess, other(color));
  }
  if (lead < 0 && lead >= -2) sides.styled.down++;
  if (lead > 0 && lead <= 2) sides.normal.down++;
  const history = chess.history({ verbose: true });
  for (const [turn, side] of [[color, sides.styled], [other(color), sides.normal]] as const) {
    if (history.some((move) => move.color === turn && book.isGambit!(positionKey(move.after)) && offersPawn(move))) side.gambits++;
  }
  let points = 0.5;
  if (chess.isCheckmate()) points = chess.turn() === color ? 0 : 1;
  else if (!chess.isGameOver()) {
    // Долгая партия: победителя определяет оценка движка.
    const [line] = (await engine.analyse(chess.fen(), { depth: 12 })).lines;
    const cp = (line.mate !== null ? Math.sign(line.mate) * 9999 : line.cp!) * (chess.turn() === color ? 1 : -1);
    points = Math.abs(cp) < 150 ? 0.5 : cp > 0 ? 1 : 0;
  }
  if (chess.isThreefoldRepetition()) repeated++;
  score += points;
  games++;
  if (show) console.log(`\n${style} ${color === "w" ? "белыми" : "чёрными"}, ${openingOf(book, fens)}, очков ${points}\n${chess.pgn({ maxWidth: 160 }).replace(/\[.*?\]\s*/g, "")}`);
}
console.log(
  `${style} ${level}: ${score} из ${games} (${Math.round((100 * score) / games)}%), повторений ${repeated}\n  с характером: ${sides.styled}\n  обычный:      ${sides.normal}`,
);
process.exit(0);
