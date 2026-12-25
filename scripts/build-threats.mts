/**
 * Собирает позиции тренажёра «Что задумал соперник?» (data/threats). Идёт около получаса: каждую позицию проверяет движок.
 *
 * Задача Lichess начинается с ошибки живого игрока. Нам нужны те, где решение задачи грозило ещё до этой ошибки:
 * человек угрозу не заметил. Берём позицию перед ошибкой, а последний ход соперника и рейтинги игроков — из самой партии.
 * База задач и партии Lichess открыты (CC0). Имена игроков никуда не записываются.
 *
 * Уже выбранные позиции остаются на месте, добираются только недостающие: на них ссылается сохранённый прогресс.
 * Чтобы выбрать заново, удали файлы data/threats/step-*.json. Если изменились правила отбора, запусти с --check:
 * выбранные позиции проверятся ещё раз, негодные заменятся.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { Chess, type Color, type Move, type Square } from "chess.js";
import type { Threat } from "../data/threats";
import { moveFromUci, toUci } from "../lib/chess/notation";
import { other } from "../lib/chess/pieces";
import { gamePhase, lineOutcome, moveMotifs, piecesOf, withTurn } from "../lib/chess/tactics";
import { expectedPoints } from "../lib/engine/score";
import type { EngineLine } from "../lib/engine/uci";
import { answerMistake, threatKind, type ThreatKind } from "../lib/training/threatWords";
import { loadGames, MAX_GAMES, readPuzzles, type LichessGame, type PuzzleRow } from "./lichess";
import { nodeEngine } from "./node-engine";

const BLOCKS = 3;
const POPULARITY = 85;
const PLAYS = 200;
/** Оба игрока слабее: примерно 1400 на chess.com. */
const PLAYERS = 1700;
/** Когда фигур и пешек на доске меньше, это уже не партия, а упражнение из учебника. */
const MEN = 10;

const DOUBLE: ThreatKind[] = ["fork", "skewer", "discovered", "pin"];
/** Ступени: в чём угроза, рейтинг задачи и сколько верных ответов должно быть. */
const STEPS: { kinds: ThreatKind[]; from: number; to: number; answers: number }[] = [
  { kinds: ["take"], from: 950, to: 1510, answers: 3 },
  { kinds: ["mate"], from: 950, to: 1510, answers: 2 },
  { kinds: DOUBLE, from: 950, to: 1650, answers: 2 },
  { kinds: ["take", "mate", ...DOUBLE], from: 1450, to: 1870, answers: 2 },
];
/** Ступень делится на куски рейтинга, и в каждом поровну позиций за белых и за чёрных. */
const PARTS = 7;
const PER_COLOR = 2;
/** Не больше стольких похожих позиций на ступени: та же фигура бьёт, та же стадия партии, тот же вид угрозы на смешанной ступени. */
const LIMITS = { piece: 10, phase: 18, kind: 12 };

/** Сантипешки. Выигрыш от угрозы и её отрыв от остальных ходов; с такой ценой ход «тоже неплох». */
const GAIN = 200;
const GAP = 100;
const WEAKER = 150;
/** Потеря шансов на победу: верный ответ, терпимый, а дальше ошибка. */
const GOOD = 0.09;
const SOSO = 0.15;
/** Насколько беглая оценка может промахнуться. Ходы, которые она не считает явной ошибкой, смотрим глубже. */
const NOISE = 0.15;

const engine = await nodeEngine();
const look = async (fen: string, depth: number, multiPv = 1): Promise<EngineLine[]> => (await engine.analyse(fen, { depth, multiPv })).lines;

/** Оценка одним числом: мат дороже любого материала. */
const value = ({ cp, mate }: EngineLine): number => (mate === null ? cp! : mate > 0 ? 10_000 - mate : -10_000 - mate);
const write = ({ cp, mate, pv }: EngineLine): string => [mate === null ? cp : `#${mate}`, ...pv.slice(0, 9)].join(" ");
const legal = (fen: string): Move[] => new Chess(fen).moves({ verbose: true });

type Candidate = { row: PuzzleRow; side: Color };

/** Быстрый взгляд: похоже ли, что решение задачи грозило ещё до ошибки. */
async function preview(row: PuzzleRow): Promise<Candidate | null> {
  const chess = new Chess(row.fen);
  const passed = withTurn(row.fen, other(chess.turn()))?.fen();
  const threat = row.moves[1];
  if (chess.isCheck() || piecesOf(chess).length < MEN || !passed || !moveFromUci(passed, threat)) return null;
  const { mate, captureGain, fork, pin, skewer, discovered } = moveMotifs(passed, threat)!;
  if (!mate && captureGain < 2 && !fork.length && !pin && !skewer && !discovered.length && !row.tags.includes("mateIn2")) return null;
  const threats = await look(passed, 9, 2);
  if (value(threats[0]) < WEAKER || threats.every(({ pv }) => pv[0] !== threat)) return null;
  // Точнее вид угрозы станет ясен после полной проверки, но лишние партии скачивать незачем.
  const kinds: ThreatKind[] = threats[0].mate !== null ? ["mate"] : captureGain >= 2 ? ["take", "fork"] : DOUBLE;
  if (!lacking(row.rating, chess.turn()).some((step) => STEPS[step].kinds.some((kind) => kinds.includes(kind)))) return null;
  const answers = await look(row.fen, 9, 2);
  if (answers.length < 2 || !playable(answers[0]) || expectedPoints(answers[0]) - expectedPoints(answers[1]) > GOOD) return null;
  return value(threats[0]) + value(answers[0]) >= GAIN ? { row, side: chess.turn() } : null;
}

/** Ученик не проигрывает и не выигрывает легко. */
const playable = (best: EngineLine): boolean => best.mate === null && expectedPoints(best) > 0.38 && expectedPoints(best) < 0.86;

/** Ход, после которого в партии возникла эта позиция. */
function lastMove(game: LichessGame, fen: string): Move | null {
  const place = (position: string) => position.split(" ").slice(0, 2).join(" ");
  const chess = new Chess();
  for (const san of game.moves) {
    const move = chess.move(san);
    if (place(move.after) === place(fen)) return move;
  }
  return null;
}

/** Позиция после хода тренера, если бы ученик пропустил свой. */
const passedFen = ({ after, color }: Move): string => withTurn(after, color)!.fen();

/** Полная проверка. null — позиция не годится. */
async function examine({ id, rating }: Pick<Threat, "id" | "rating">, last: Move, need: number): Promise<Threat | null> {
  const fen = last.after;
  const passed = passedFen(last);
  const replies = legal(fen);
  // С превращениями слишком много похожих ходов.
  if ([...replies, ...legal(passed)].some(({ promotion }) => promotion)) return null;
  const [best] = await look(fen, 17);
  if (!playable(best)) return null;

  const lines = await look(passed, 14, 8);
  const [main] = lines;
  const calm = -value(best);
  /** Поле, на котором ход выигрывает фигуру: взять её можно и по-разному. */
  const prey = (line: EngineLine): string | null => {
    const { move, captureGain } = moveMotifs(passed, line.pv[0])!;
    return captureGain >= 2 ? move.to : null;
  };
  const counts = (line: EngineLine): boolean =>
    main.mate !== null ? line.mate !== null && line.mate > 0 && line.mate <= main.mate
    : value(main) - value(line) <= 50 || (prey(line) !== null && prey(line) === prey(main) && value(line) - calm >= WEAKER);
  const threats = lines.filter(counts);
  const others = lines.filter((line) => !counts(line));
  if (value(main) - calm < GAIN || threats.length > 3 || threats.some((line) => !threatKind(passed, write(line)))) return null;
  if (main.mate === null && ((others[0] && value(main) - value(others[0]) < GAP) || lineOutcome(passed, main.pv, last.color).swing < 2)) return null;
  // Дальше восьмого хода не смотрим, поэтому восьмой уже должен быть слабым.
  if (lines.length === 8 && (!others.length || value(others.at(-1)!) - calm >= WEAKER)) return null;

  // Угрозу создал последний ход: раньше этот удар был невозможен или давал меньше.
  const [from, to] = [main.pv[0].slice(0, 2), main.pv[0].slice(2, 4)];
  const early = legal(last.before).find((move) => move.from === from && move.to === to);
  if (early && (early.san.includes("#") || value(main) + value((await look(early.after, 12))[0]) < WEAKER)) return null;

  const answers: { uci: string; loss: number }[] = [];
  const passable: string[] = [];
  const mistakes: string[] = [];
  for (const move of replies) {
    const uci = toUci(move);
    const after = new Chess(move.after);
    if (after.isCheckmate()) answers.push({ uci, loss: 0 });
    else if (after.isGameOver()) return null;
    else {
      const lost = (reply: EngineLine) => expectedPoints(best) + expectedPoints(reply) - 1;
      let [reply] = await look(move.after, 13);
      if (lost(reply) < SOSO + NOISE) [reply] = await look(move.after, 16);
      const loss = lost(reply);
      if (loss < GOOD) answers.push({ uci, loss });
      else if (loss < SOSO) passable.push(uci);
      else mistakes.push(`${uci} ${write(reply)}`);
    }
  }
  if (answers.length < need || answers.length > 12 || passable.length > 4 || mistakes.length < Math.max(5, replies.length * 0.3)) return null;
  // Просто отобрать фигуру назад — не ответ на угрозу.
  if (last.captured && answers.some(({ uci }) => uci.slice(2, 4) === last.to)) return null;
  // Почти каждую ошибку тренер должен показать на деле, а не словами «мне играть легче».
  const vague = mistakes.filter((line) => answerMistake(fen, line.slice(0, 4), line.slice(5)).notes.some((note) => note.includes("После него")));
  if (vague.length > 3) return null;

  const written: string[] = [];
  for (const { uci } of answers.sort((a, b) => a.loss - b.loss)) {
    // Назвать верным проигрывающий ход хуже всего. Если движок передумал, позиция слишком запутанная.
    const after = new Chess(moveFromUci(fen, uci)!.after);
    if (!after.isCheckmate() && expectedPoints(best) + expectedPoints((await look(after.fen(), 19))[0]) - 1 > SOSO) return null;
    // Чем ученик ответит, если угроза всё-таки последует.
    const carried = moveFromUci(moveFromUci(fen, uci)!.after, main.pv[0]);
    written.push([uci, carried && (await look(carried.after, 13))[0]?.pv[0]].filter(Boolean).join(" "));
  }
  const weaker = others.filter((line) => value(line) - calm >= WEAKER).map(({ pv }) => pv[0]);
  return { id, rating, fen: last.before, move: toUci(last), threats: threats.map(write), weaker, answers: written, passable, mistakes };
}

/** Угроза того вида, что обещает ступень, и верных ответов хватает. */
function suits({ fen, move, threats, answers }: Threat, step: number): boolean {
  const passed = passedFen(moveFromUci(fen, move)!);
  return answers.length >= STEPS[step].answers && threats.every((line) => STEPS[step].kinds.includes(threatKind(passed, line)!));
}

const file = (step: number): string => `data/threats/step-${step + 1}.json`;
const store = (step: number): Promise<void> => writeFile(file(step), `[\n${steps[step].map((threat) => JSON.stringify(threat)).join(",\n")}\n]\n`);
const steps: Threat[][] = await Promise.all(STEPS.map(async (_, step) => (existsSync(file(step)) ? JSON.parse(await readFile(file(step), "utf8")) : [])));
const used = new Set(steps.flat().map(({ id }) => id));

if (process.argv.includes("--check")) {
  for (const [step, list] of steps.entries()) {
    steps[step] = [];
    for (const old of list) {
      const threat = await examine(old, moveFromUci(old.fen, old.move)!, STEPS[step].answers);
      if (threat && suits(threat, step)) steps[step].push(threat);
    }
    await store(step);
    console.log(`Ступень ${step + 1}: из ${list.length} осталось ${steps[step].length}`);
  }
}

const partOf = (step: number, rating: number): number => Math.floor(((rating - STEPS[step].from) / (STEPS[step].to - STEPS[step].from)) * PARTS);
/** На каких ступенях ещё не хватает позиции такого рейтинга за эту сторону. */
const lacking = (rating: number, side: Color): number[] =>
  STEPS.flatMap(({ from, to }, step) => {
    if (rating < from || rating >= to) return [];
    const same = steps[step].filter((threat) => partOf(step, threat.rating) === partOf(step, rating) && threat.fen.split(" ")[1] !== side);
    return same.length < PER_COLOR ? [step] : [];
  });

/** Чем позиция похожа на другие. */
function traits({ fen, move, threats }: Threat): { piece: string; phase: string; kind: string } {
  const passed = new Chess(passedFen(moveFromUci(fen, move)!));
  const uci = threats[0].split(" ")[1];
  return { piece: passed.get(uci.slice(0, 2) as Square)!.type, phase: gamePhase(passed), kind: threatKind(passed.fen(), threats[0])! };
}
function varied(threat: Threat, step: number): boolean {
  const mine = traits(threat);
  const same = (trait: keyof typeof LIMITS) => steps[step].filter((old) => traits(old)[trait] === mine[trait]).length;
  return same("piece") < LIMITS.piece && same("phase") < LIMITS.phase && (STEPS[step].kinds.length <= DOUBLE.length || same("kind") < LIMITS.kind);
}

const rows: PuzzleRow[] = [];
for await (const row of readPuzzles(BLOCKS)) {
  if (row.rating >= STEPS[0].from && row.rating < STEPS.at(-1)!.to && row.popularity >= POPULARITY && row.plays >= PLAYS && !used.has(row.id)) rows.push(row);
}
// Сначала те, что больше нравятся игрокам. При равенстве порядок не зависит от запуска.
rows.sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id));
console.log(`Подходящих задач: ${rows.length}`);

const total = STEPS.length * PARTS * PER_COLOR * 2;
async function choose(batch: Candidate[]): Promise<void> {
  const games = await loadGames([...new Set(batch.map(({ row }) => row.gameId))]);
  for (const candidate of batch) {
    const { row, side } = candidate;
    const game = games.get(row.gameId);
    const wanted = lacking(row.rating, side);
    if (!game || !wanted.length || game.rating >= PLAYERS) continue;
    const last = lastMove(game, row.fen);
    const threat = last && (await examine(row, last, Math.min(...wanted.map((step) => STEPS[step].answers))));
    const step = threat ? wanted.find((i) => suits(threat, i) && varied(threat, i)) : undefined;
    if (step === undefined) continue;
    steps[step] = [...steps[step], threat!].sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));
    await store(step);
  }
  console.log(`Выбрано ${steps.flat().length} из ${total}: ${steps.map((list) => list.length).join(", ")}`);
}

let batch: Candidate[] = [];
for (const row of rows) {
  if (steps.flat().length >= total) break;
  const side = row.fen.split(" ")[1] as Color;
  if (!lacking(row.rating, side).length) continue;
  const candidate = await preview(row);
  if (candidate) batch.push(candidate);
  if (batch.length < MAX_GAMES) continue;
  await choose(batch);
  batch = [];
}
if (batch.length) await choose(batch);
engine.close();
