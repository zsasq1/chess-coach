/**
 * Проверка живого тренера: 20 позиций с известными ошибками идут через сам сайт.
 * В одном окне: npm run dev, в другом: npm run check:coach
 * Ключ DeepSeek берёт сервер. Без ключа видно, что тренер скажет готовыми фразами.
 */
import { readFileSync, readdirSync } from "node:fs";
import { Chess, type Color, type Move } from "chess.js";
import { buildFacts, punish, type TurnFacts } from "../lib/coach/facts.ts";
import { templateComment } from "../lib/coach/templates.ts";
import { parseUci, toUci } from "../lib/chess/notation.ts";
import { judgeMove, THINK } from "../lib/game/judge.ts";
import { nodeEngine } from "./node-engine.ts";

const site = process.env.SITE_URL || "http://localhost:3000";
const PER_THEME = 2;
/** Часть первых ходов движок ошибкой не считает, поэтому берём позиции с запасом. */
const TRIES = 6;

type Puzzle = { fen: string; moves: string };
const cases = readdirSync("data/lessons").flatMap((file) => {
  const puzzles = JSON.parse(readFileSync(`data/lessons/${file}`, "utf8")) as Puzzle[];
  const step = Math.floor(puzzles.length / TRIES);
  // Первый ход задачи Lichess и есть ошибка, которую наказывает решение.
  return Array.from({ length: TRIES }, (_, i) => ({ theme: file.replace(".json", ""), ...puzzles[i * step + 5] }));
});

let cookie = "";
if (process.env.APP_PASSWORD) {
  const login = await fetch(`${site}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: process.env.APP_PASSWORD }),
  });
  cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
}

// Загрузчик движка в Node.js убирает глобальный fetch, поэтому запоминаем его заранее.
const request = globalThis.fetch;
const engine = await nodeEngine();
const book = { has: () => false, name: () => null } as never;
type Entry = { item: Puzzle & { theme: string }; move: Move; reply: Move; facts: TurnFacts; refutation: string };
const prepared: Entry[] = [];
for (const item of cases) {
  if (prepared.filter((entry) => entry.item.theme === item.theme).length === PER_THEME) continue;
  const chess = new Chess(item.fen);
  const playerColor: Color = chess.turn();
  const [uci, refutation] = item.moves.split(" ");
  const move = chess.move(parseUci(uci));
  const before = await engine.analyse(item.fen, THINK);
  const judgement = await judgeMove({ engine, fenBefore: item.fen, move, before, previous: null, previousPoints: null, book });
  // Как в партии: тренер уже ответил на доске.
  const punishment = judgement.answer && punish(item.fen, uci, before, judgement.answer, { missed: judgement.cls === "miss" });
  if (!punishment) continue;
  const { reply, notes } = punishment;
  const facts = buildFacts({
    fen: reply.after, playerColor, opening: null, playerPoints: judgement.after, paused: true,
    player: { fenBefore: item.fen, uci, cls: judgement.cls, before, mistake: { notes, refutation: null } },
    coach: { fenBefore: move.after, uci: toUci(reply), threat: null },
  });
  prepared.push({ item, move, reply, facts, refutation });
}
engine.close();

async function askCoach(entry: Entry) {
  const started = Date.now();
  let reply: { text?: string | null; reason?: string; error?: string };
  try {
    const response = await request(`${site}/api/coach/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ facts: entry.facts, fens: [entry.item.fen, entry.move.after, entry.reply.after], recent: [] }),
    });
    reply = await response.json();
  } catch (error) {
    reply = { error: `сайт ${site} не отвечает: ${(error as Error).message}` };
  }
  return { ...entry, reply, ms: Date.now() - started };
}

const results = await Promise.all(prepared.map(askCoach));
for (const { item, move, facts, refutation, reply, ms } of results) {
  console.log(`\n[${item.theme}] ${item.fen}`);
  console.log(`  ход ${move.san}, наказание ${refutation}, лучший ход скрыт: ${facts.secret ? facts.secret.piece + facts.secret.to : "нет"}`);
  console.log(`  факты:   ${facts.player?.notes.join(" ")}`);
  console.log(`  тренер:  ${reply.text ?? `— (${reply.error ?? reply.reason})`}${reply.text ? ` [${ms} мс]` : ""}`);
  if (!reply.text) console.log(`  шаблон:  ${templateComment(facts)}`);
}
const live = results.filter((r) => r.reply.text).length;
console.log(`\nЖивых ответов: ${live} из ${results.length}. Остальные заменены готовыми фразами.`);
process.exit(0);
