import { Chess, type Move } from "chess.js";
import { moveFromUci } from "../chess/notation";
import { other } from "../chess/pieces";
import { gamePhase, hangingPieces, moveMotifs, type MoveMotifs, type Phase } from "../chess/tactics";
import { outcomeMood, type Mood } from "../coach/emotions";
import { isGift } from "../coach/facts";
import { aftermath, fit, goodWords, lineStory, moveWords, slackWords, stepTitle, type Told } from "../coach/report-words";
import { isBad, type MoveClass } from "../engine/classify";
import { expectedPoints, flipScore, gameAccuracy } from "../engine/score";
import type { UciEngine } from "../engine/uci";
import { headlineOf } from "./headline";
import { gameRating } from "./rating";
import { coachWatched, fenBefore, saidHeadline } from "./review";
import { skillOfMove, skillRank } from "./skills";
import type { MoveRecord, SavedGame } from "./types";

export type Side = MoveRecord["by"];
export const SIDES: Side[] = ["player", "coach"];

export type ReportPhase = "opening" | "tactics" | "strategy" | "endgame";
export const REPORT_PHASE: Record<ReportPhase, string> = {
  opening: "Дебют",
  tactics: "Тактика",
  strategy: "Стратегия",
  endgame: "Эндшпиль",
};

/** Очко навыка: какой ход его принёс. */
export type SkillPoint = { skill: string; index: number };

/** Отчёт о партии. Считается из уже оценённых ходов, без движка. */
export type Report = {
  accuracy: Record<Side, number | null>;
  counts: Record<Side, Partial<Record<MoveClass, number>>>;
  /** Примерный рейтинг, на который похожа игра. */
  rating: Record<Side, number | null>;
  /** Ученик отменял ходы: рейтинг считается по первым попыткам. */
  retried: boolean;
  /** Значок за каждую часть партии; null — до неё не дошло или ходов слишком мало. */
  phases: Record<ReportPhase, Record<Side, MoveClass | null>>;
  skills: SkillPoint[];
  /** Ключевые ходы по порядку: по ним ведёт кнопка «Далее». */
  keys: number[];
  /** Главная мысль тренера о партии, одно-два предложения. */
  headline: string;
  mood: Mood;
};

/** Всё, что тренер говорит об одном ходе. */
export type Step = {
  cls: MoveClass | null;
  /** «d4 — книжный ход» */
  title: string;
  text: string;
  /** Оценка со знаком, как на chess.com: «+0.2» — лучше у белых. */
  score: string;
  mood: Mood;
  /** Навык, за который этот ход принёс очко. */
  skill: string | null;
  /** Лучший ход вместо сделанного; null — сделанный и был лучшим или книжным. */
  best: string | null;
  /** Есть что показать на доске: к чему ведёт ход. */
  canShow: boolean;
  /** Ученик может попробовать найти ход сильнее. */
  canRetry: boolean;
};

const bySide = <T>(of: (side: Side) => T): Record<Side, T> => ({ player: of("player"), coach: of("coach") });

export function signedScore(move: Pick<MoveRecord, "white" | "score"> | undefined): string {
  if (!move) return "0.0";
  if (/^[0.]+$|мат/.test(move.score) || move.white === 0.5) return move.score;
  return `${move.white > 0.5 ? "+" : "−"}${move.score}`;
}

const STRONG: MoveClass[] = ["brilliant", "great", "tricky", "best", "excellent", "good", "book"];
const GAME_LIMIT = { keys: 15, skills: 10, sameSkill: 2 };
/** Меньше ключевых ходов — листать нечего, и в разбор попадают неточности. */
const FEW_KEYS = 10;

type Seen = { fen: string; motifs: MoveMotifs; phase: Phase; tactical: boolean };
type Graded = Seen & { move: MoveRecord; index: number; cls: MoveClass; loss: number };

const playedAt = (game: SavedGame, index: number): Move | null => (index < 0 ? null : moveFromUci(fenBefore(game, index), game.moves[index].uci));

/** Лучший или сделанный ход что-то забирал с выгодой, нападал на две фигуры, спасал или терял. */
function isTactical(move: MoveRecord, fen: string, motifs: MoveMotifs): boolean {
  if (isBad(move.cls!) || ["brilliant", "great", "tricky"].includes(move.cls!)) return true;
  const sharp = (m: MoveMotifs): boolean =>
    m.mate || m.fork.length > 0 || m.skewer !== null || m.pin !== null || m.discovered.length > 0 || m.captureGain >= 2 || m.sacrifice >= 2 || m.rescues !== null;
  return sharp(motifs) || Boolean(move.best && move.best !== move.uci && sharp(moveMotifs(fen, move.best)!));
}

/** Разглядеть ход — самое долгое в отчёте. Второй раз на тот же ход не смотрим. */
const seen = new WeakMap<MoveRecord, Seen>();
function look(game: SavedGame, index: number): Seen {
  const move = game.moves[index];
  const fen = fenBefore(game, index);
  const known = seen.get(move);
  if (known?.fen === fen) return known;
  const motifs = moveMotifs(fen, move.uci)!;
  const fresh = { fen, motifs, phase: gamePhase(new Chess(fen)), tactical: isTactical(move, fen, motifs) };
  seen.set(move, fresh);
  return fresh;
}

/** Очки за навыки: за ход одно, самое ценное. Если ходов с навыками слишком много, остаются самые показательные. */
function skillPoints(game: SavedGame, graded: Graded[]): SkillPoint[] {
  const own = graded.filter(({ move }) => move.by === "player");
  const limit = Math.min(GAME_LIMIT.skills, Math.ceil(own.length / 3));
  const seen: Record<string, number> = {};
  return own
    .filter(({ cls }) => STRONG.includes(cls))
    .flatMap(({ move, index, fen, cls, motifs }): SkillPoint[] => {
      const skill = skillOfMove(fen, move.uci, { previous: playedAt(game, index - 1), sound: cls === "brilliant", motifs });
      return skill ? [{ skill, index }] : [];
    })
    .filter(({ skill }) => (seen[skill] = (seen[skill] ?? 0) + 1) <= GAME_LIMIT.sameSkill)
    .sort((a, b) => skillRank(a.skill) - skillRank(b.skill) || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index);
}

const lastBook = (game: SavedGame): number => game.moves.findLastIndex((move) => move.cls === "book");

/** Ходы, на которых стоит остановиться. В длинной партии — только самые важные. */
function keyMoves(game: SavedGame, graded: Graded[], skills: SkillPoint[]): number[] {
  const weight = ({ move, index, cls, loss }: Graded): number => {
    if (index === game.moves.length - 1 || index === lastBook(game)) return 10;
    if (cls === "brilliant") return 5;
    // Ошибка важнее, если она дорогая; своя — важнее ошибки тренера.
    if (isBad(cls)) return 0.8 + loss * 5 + (move.by === "player" ? 0.3 : 0);
    if (cls === "great" || cls === "tricky") return move.by === "player" ? 1.8 : 1.2;
    const point = skills.find((skill) => skill.index === index);
    return point ? (skillRank(point.skill) < 10 ? 1.7 : 1.4) : 0;
  };
  const pick = (list: Graded[], count: number) => list.sort((a, b) => weight(b) - weight(a) || b.loss - a.loss).slice(0, count);
  const keys = pick(graded.filter((move) => weight(move) > 0), GAME_LIMIT.keys);
  const worth = ({ move, loss }: Graded) => loss + (move.by === "player" ? 0.05 : 0);
  const extra = graded.filter((move) => weight(move) === 0 && move.cls === "inaccuracy").sort((a, b) => worth(b) - worth(a)).slice(0, Math.max(0, FEW_KEYS - keys.length));
  return [...keys, ...extra].map(({ index }) => index).sort((a, b) => a - b);
}

function phaseGrade(moves: Graded[]): MoveClass | null {
  const accuracy = gameAccuracy(moves.map(({ loss }) => loss));
  if (accuracy === null) return null;
  // В решённой позиции точность высокая у любых ходов, даже если фигуры отдаются даром: такая неточность — с объяснением.
  const given = moves.filter(({ cls, move }) => cls === "inaccuracy" && move.notes?.length).length / moves.length;
  if (given >= 0.2 && accuracy >= 65) return given >= 0.4 ? "mistake" : "inaccuracy";
  return accuracy >= 90 ? "best" : accuracy >= 78 ? "good" : accuracy >= 65 ? "inaccuracy" : accuracy >= 50 ? "mistake" : "blunder";
}

export function buildReport(game: SavedGame): Report {
  const graded = game.moves.flatMap((move, index): Graded[] => (move.cls ? [{ ...look(game, index), move, index, cls: move.cls, loss: move.loss ?? 0 }] : []));
  const parts: Record<ReportPhase, Graded[]> = { opening: [], tactics: [], strategy: [], endgame: [] };
  for (const item of graded) {
    const { phase, tactical } = item;
    if (phase !== "middlegame") parts[phase].push(item);
    if (tactical) parts.tactics.push(item);
    else if (phase === "middlegame") parts.strategy.push(item);
  }
  const of = (side: Side, list: Graded[]) => list.filter(({ move }) => move.by === side);
  const skills = skillPoints(game, graded);
  const report = {
    accuracy: bySide((side) => gameAccuracy(of(side, graded).map(({ loss }) => loss))),
    counts: bySide((side) => {
      const counts: Partial<Record<MoveClass, number>> = {};
      for (const { cls } of of(side, graded)) counts[cls] = (counts[cls] ?? 0) + 1;
      return counts;
    }),
    rating: bySide((side) => gameRating(game, side)),
    retried: game.moves.some((move) => move.first),
    phases: {
      opening: bySide((side) => phaseGrade(of(side, parts.opening))),
      tactics: bySide((side) => phaseGrade(of(side, parts.tactics))),
      strategy: bySide((side) => phaseGrade(of(side, parts.strategy))),
      endgame: bySide((side) => phaseGrade(of(side, parts.endgame))),
    },
    skills,
    keys: keyMoves(game, graded, skills),
  };
  // Проиграна партия боту или другу: тренеру нечему торжествовать, он поддерживает.
  const byMate = (game.moves.at(-1)?.san.includes("#") ?? false) && !(coachWatched(game) && game.outcome === "loss");
  return { ...report, headline: saidHeadline(game) ?? headlineOf(game, report), mood: game.outcome ? outcomeMood(game.outcome, byMate) : "calm" };
}

/** Дольше этого подряд не считаем: кадр длится 8–16 мс. */
const SLICE_MS = 5;

/** Тот же отчёт, но по частям. Длинная партия целиком занимает несколько кадров, и анимация на экране дёрнулась бы. */
export async function prepareReport(game: SavedGame): Promise<Report> {
  let since = performance.now();
  for (const [index, move] of game.moves.entries()) {
    if (move.cls) look(game, index);
    if (performance.now() - since < SLICE_MS) continue;
    await new Promise((resolve) => setTimeout(resolve));
    since = performance.now();
  }
  return buildReport(game);
}

/** Лицо меняется редко: только на блестящих ходах, зевках и мате. За чужого соперника тренер не радуется и не краснеет. */
function stepMood(record: MoveRecord, watched: boolean): Mood {
  const mine = record.by === "coach";
  if (mine && watched) return record.san.includes("#") ? "sigh" : record.cls === "blunder" ? "wink" : "calm";
  if (record.san.includes("#")) return mine ? "checkmate" : "champion";
  if (record.cls === "brilliant") return mine ? "wink" : "brilliant";
  if (record.cls === "blunder") return mine ? "facepalm" : "blunder";
  return "calm";
}

const isWhiteAt = (game: SavedGame, index: number): boolean => (game.moves[index].by === "player") === (game.playerColor === "w");

const toldAt = (game: SavedGame, index: number): Told => {
  const record = game.moves[index];
  return { fen: fenBefore(game, index), uci: record.uci, by: record.by, previous: playedAt(game, index - 1), cls: record.cls ?? null, score: record.score, points: isWhiteAt(game, index) ? record.white : 1 - record.white, bot: coachWatched(game) };
};

/** Перед ходом у ходящего был мат в столько ходов; 0 — не было. */
function mateBefore(game: SavedGame, index: number): number {
  const previous = game.moves[index - 1];
  const mate = previous && /^М(\d+)$/.exec(previous.score);
  return mate && (previous.white > 0.5) === isWhiteAt(game, index) ? Number(mate[1]) : 0;
}

/** Название дебюта посреди фразы: «это сицилианская защита». Непереведённые английские названия не трогаем. */
const insidePhrase = (opening: string) => opening.replace(/^[А-ЯЁ]/, (letter) => letter.toLowerCase());

function stepText(game: SavedGame, index: number): string {
  const told = toldAt(game, index);
  const { cls } = told;
  const { notes, best = null } = game.moves[index];
  if (!cls) return moveWords(told) ?? "Этот ход ещё не оценён.";
  if (index === lastBook(game) && game.opening) return `Это ${insidePhrase(game.opening)}. Здесь книжные ходы кончаются, дальше думаем сами.`;
  // Отданная нарочно пешка — не зевок: гамбитёр называет её цену, а не извиняется.
  const costly = (cls === "inaccuracy" && !notes?.length) || (cls === "mistake" && notes?.[0]?.includes("пешк"));
  if (costly && told.by === "coach" && isGift(playedAt(game, index)!, game.style)) {
    return `${coachWatched(game) ? "Пешка отдана" : "Пешку я отдал"} нарочно, чтобы быстрее вывести фигуры. Но здесь она стоила дороже.`;
  }
  const next = game.moves[index + 1];
  if ((isBad(cls) || cls === "inaccuracy") && notes?.length) {
    const move = next && playedAt(game, index + 1);
    return fit(...notes.slice(0, 2), move && aftermath(notes[0], { move, by: next.by, cls: next.cls ?? null }, told.bot));
  }
  if (isBad(cls) || cls === "inaccuracy") {
    const strong = next?.cls && ["brilliant", "great", "tricky", "best", "excellent"].includes(next.cls);
    return slackWords(told, best, index, strong ? toldAt(game, index + 1) : null, mateBefore(game, index));
  }
  // Мат пропущен, но всё и так выиграно: оценка хорошая, а сказать об этом стоит.
  if (mateBefore(game, index) === 1 && !game.moves[index].san.includes("#") && told.points! > 0.9) return "Здесь был мат в 1 ход! Но позиция и так выиграна.";
  return goodWords(told, index);
}

export function stepOf(game: SavedGame, report: Report, index: number): Step {
  const record = game.moves[index];
  if (!record) {
    return { cls: null, title: "Начало партии", text: "Листай ходы стрелками. «Далее» ведёт к следующему важному моменту.", score: "0.0", mood: "calm", skill: null, best: null, canShow: false, canRetry: false };
  }
  const fen = fenBefore(game, index);
  const move = moveFromUci(fen, record.uci)!;
  const cls = record.cls ?? null;
  const best = record.best && record.best !== record.uci && cls !== "book" && !record.san.includes("#") ? record.best : null;
  const poor = cls !== null && (isBad(cls) || cls === "inaccuracy");
  const skill = report.skills.find((point) => point.index === index)?.skill ?? null;
  return {
    cls,
    title: stepTitle(move, cls),
    text: stepText(game, index),
    score: signedScore(record),
    mood: stepMood(record, coachWatched(game)),
    skill,
    best,
    canShow: hasStory(record, cls, skill),
    canRetry: poor && record.by === "player" && best !== null,
  };
}

/** После ошибки видно, чем она наказывается, после сильного удара — что он приносит. В остальных ходах показывать нечего. */
function hasStory(record: MoveRecord, cls: MoveClass | null, skill: string | null): boolean {
  const after = new Chess(record.fen);
  if (cls === null || after.isGameOver()) return false;
  if (cls === "mistake" || cls === "blunder") return true;
  if (cls === "miss" || cls === "inaccuracy") return hangingPieces(record.fen, other(after.turn())).length > 0;
  return ["brilliant", "great", "tricky"].includes(cls) || ["fork", "skewer", "discovered", "sacrifice"].includes(skill ?? "");
}

/** Вариант, который доска проигрывает сама. */
export type Line = {
  /** Позиция перед первым ходом варианта. */
  fen: string;
  moves: string[];
  /** Что в нём видно, одно предложение. */
  text: string;
};

const SEARCH = { depth: 14, movetime: 700 } as const;

/** «Показать»: к чему ведёт сделанный ход. Считает движок, поэтому ответ приходит не сразу. */
export async function showLine(game: SavedGame, index: number, engine: UciEngine, signal?: AbortSignal): Promise<Line | null> {
  const { fen, cls, by } = game.moves[index];
  const [line] = (await engine.analyse(fen, { ...SEARCH, signal })).lines;
  if (!line) return null;
  const poor = cls && (isBad(cls) || cls === "inaccuracy");
  // Плохой ход показываем глазами того, кто его наказывает, хороший — глазами того, кто его сделал.
  const answerer: Side = by === "player" ? "coach" : "player";
  const points = expectedPoints(line);
  const story = lineStory(fen, line, poor ? answerer : by, game.playerColor, poor ? points : 1 - points, playedAt(game, index), coachWatched(game), true);
  return story && { fen, ...story };
}

/** «Лучший»: сильнейший ход вместо сделанного и что из него выходит. */
export async function bestLine(game: SavedGame, index: number, engine: UciEngine, signal?: AbortSignal): Promise<Line | null> {
  const fen = fenBefore(game, index);
  const { by, best: known } = game.moves[index];
  // Ход тот же, что в отчёте и на стрелке: новый поиск мог бы выбрать другой.
  const best = known ?? (await engine.analyse(fen, { ...SEARCH, signal })).best;
  const move = best && moveFromUci(fen, best);
  if (!move) return null;
  const [reply] = (await engine.analyse(move.after, { ...SEARCH, signal })).lines;
  const score = reply ? flipScore(reply) : { cp: null, mate: null };
  // У соперника мат в N ходов после нашего хода — это N+1 ход, считая первый.
  const line = { pv: [best, ...(reply?.pv ?? [])], cp: score.cp, mate: score.mate !== null && score.mate > 0 ? score.mate + 1 : score.mate };
  const story = lineStory(fen, line, by, game.playerColor, reply ? expectedPoints(score) : move.san.includes("#") ? 1 : 0.5, playedAt(game, index - 1), coachWatched(game));
  return story && { fen, ...story };
}
