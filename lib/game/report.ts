import { moveFromUci, spokenMove } from "../chess/notation";
import { gamePhase, moveMotifs } from "../chess/tactics";
import { moveNotes } from "../coach/facts";
import type { Mood } from "../coach/emotions";
import { CLASS_LABEL, isBad, type MoveClass } from "../engine/classify";
import { gameAccuracy } from "../engine/score";
import type { UciEngine } from "../engine/uci";
import { Chess } from "chess.js";
import { fenBefore } from "./review";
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
  if (/^[0.]+$/.test(move.score) || move.white === 0.5) return move.score;
  return `${move.white > 0.5 ? "+" : "−"}${move.score}`;
}

export function buildReport(game: SavedGame): Report {
  const graded = game.moves.map((move, index) => ({ move, index })).filter(({ move }) => move.cls);
  const losses = (side: Side, phase?: string) =>
    graded
      .filter(({ move, index }) => move.by === side && (!phase || gamePhase(new Chess(fenBefore(game, index))) === phase))
      .map(({ move }) => move.loss ?? 0);
  const grade = (list: number[]): MoveClass | null => {
    if (list.length < 2) return null;
    const accuracy = gameAccuracy(list)!;
    return accuracy >= 90 ? "best" : accuracy >= 80 ? "good" : accuracy >= 65 ? "inaccuracy" : accuracy >= 50 ? "mistake" : "blunder";
  };
  const skills = graded.flatMap(({ move, index }): SkillPoint[] => {
    if (move.by !== "player" || isBad(move.cls!) || move.cls === "inaccuracy") return [];
    const motifs = moveMotifs(fenBefore(game, index), move.uci)!;
    const skill = motifs.fork.length ? "fork" : motifs.castles ? "castle" : motifs.develops ? "develop" : null;
    return skill ? [{ skill, index }] : [];
  });
  const loud: MoveClass[] = ["brilliant", "great", "tricky", "miss", "mistake", "blunder"];
  return {
    accuracy: bySide((side) => gameAccuracy(losses(side))),
    counts: bySide((side) => {
      const counts: Partial<Record<MoveClass, number>> = {};
      for (const { move } of graded) if (move.by === side) counts[move.cls!] = (counts[move.cls!] ?? 0) + 1;
      return counts;
    }),
    rating: bySide((side) => {
      const accuracy = gameAccuracy(losses(side));
      return accuracy === null ? null : Math.max(100, Math.round((accuracy - 50) * 0.4) * 100);
    }),
    phases: {
      opening: bySide((side) => grade(losses(side, "opening"))),
      tactics: bySide((side) => grade(losses(side))),
      strategy: bySide((side) => grade(losses(side, "middlegame"))),
      endgame: bySide((side) => grade(losses(side, "endgame"))),
    },
    skills,
    keys: graded.filter(({ move, index }) => loud.includes(move.cls!) || skills.some((point) => point.index === index)).map(({ index }) => index),
    headline: game.outcome === "win" ? "Отличная победа! Посмотрим, какие ходы её принесли." : "Партия полезная: разберём, где можно было сыграть сильнее.",
    mood: game.outcome === "win" ? "victory" : "calm",
  };
}

export function stepOf(game: SavedGame, report: Report, index: number): Step {
  const record = game.moves[index];
  if (!record) {
    return { cls: null, title: "Начало партии", text: "Листай ходы стрелками. «Далее» ведёт к следующему важному моменту.", score: "0.0", mood: "calm", skill: null, best: null, canShow: false, canRetry: false };
  }
  const fen = fenBefore(game, index);
  const move = moveFromUci(fen, record.uci)!;
  const cls = record.cls ?? null;
  const best = record.best && record.best !== record.uci && cls !== "book" ? record.best : null;
  const poor = cls !== null && (isBad(cls) || cls === "inaccuracy");
  const spoken = spokenMove(move);
  return {
    cls,
    title: cls ? `${spoken[0].toUpperCase()}${spoken.slice(1)} — ${CLASS_LABEL[cls].toLowerCase()}` : spoken,
    text: (record.notes ?? moveNotes(moveMotifs(fen, record.uci)!)).slice(0, 2).join(" "),
    score: signedScore(record),
    mood: "calm",
    skill: report.skills.find((point) => point.index === index)?.skill ?? null,
    best,
    canShow: poor,
    canRetry: poor && record.by === "player" && best !== null,
  };
}

/** Вариант, который доска проигрывает сама. */
export type Line = {
  /** Позиция перед первым ходом варианта. */
  fen: string;
  moves: string[];
  /** Что в нём видно, одно предложение. */
  text: string;
};

/** «Показать»: к чему ведёт сделанный ход. Считает движок, поэтому ответ приходит не сразу. */
export async function showLine(game: SavedGame, index: number, engine: UciEngine, signal?: AbortSignal): Promise<Line | null> {
  const { fen } = game.moves[index];
  const [line] = (await engine.analyse(fen, { depth: 14, movetime: 700, signal })).lines;
  return line ? { fen, moves: line.pv.slice(0, 4), text: "Вот что получится после этого хода." } : null;
}

/** «Лучший»: сильнейший ход вместо сделанного и что из него выходит. */
export async function bestLine(game: SavedGame, index: number, engine: UciEngine, signal?: AbortSignal): Promise<Line | null> {
  const fen = fenBefore(game, index);
  const [line] = (await engine.analyse(fen, { depth: 14, movetime: 700, signal })).lines;
  return line ? { fen, moves: line.pv.slice(0, 3), text: "Этот ход был сильнее." } : null;
}
