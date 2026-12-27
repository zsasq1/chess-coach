import { useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import { OUTCOME_WORDS } from "../coach/templates";
import { ungraded } from "./grade";
import { gradedSoFar, gradeFinished, type Holder } from "./grading";
import type { Report } from "./report";
import type { SavedGame } from "./types";

/** Партия закончилась: всё, что показывает окно итога. */
export type Finish = {
  /** «Победа!», «Чёрные выиграли», «Ничья» */
  title: string;
  /** Почему, со строчной буквы и без точки: «мат», «соперник сдаётся» */
  reason: string;
  /** null — движок досматривает последние ходы. */
  report: Report | null;
  /** Движок упал или не успевает: отчёт пока только по тем ходам, что оценены. Досчитает — отчёт сменится полным. */
  partial?: true;
};

/** Окно ждёт все оценки не дольше этого, потом показывает то, что есть. */
export const PATIENCE_MS = 6000;
/** Тренер договаривает партию раньше, чем откроется окно. */
export const WORDS_MS = 700;
/** Отчёт не загрузился: через столько пробуем снова. */
const AGAIN_MS = 3000;

/** Причины, которым в одной строке узкого телефона тесно. Сохранённые слова прежние: по ним отчёт узнаёт, чем кончилась партия. */
const SHORT: Record<string, string> = {
  "Пат: ходов нет, но шаха тоже нет.": "пат: ходить нечем",
  "Позиция повторилась три раза.": "позиция повторилась трижды",
  "Фигур не хватает, чтобы поставить мат.": "фигур для мата не хватает",
  "Пятьдесят ходов без взятий и ходов пешками.": "50 ходов без взятий",
  "Партия закончилась сдачей.": "партия сдана",
  "Сдача друга.": "соперник сдаётся",
  "У друга вышло время.": "у соперника вышло время",
  "Друга долго не было на связи.": "соперника нет на связи",
  "Тебя долго не было на связи.": "долго не было связи",
  "Время вышло, но другу нечем поставить мат.": "время вышло, мат невозможен",
  "У друга вышло время, но ставить мат нечем.": "время вышло, мат невозможен",
};

function titleOf({ outcome, playerColor }: SavedGame): string {
  if (outcome === "win") return "Победа!";
  if (outcome === "draw") return "Ничья";
  return playerColor === "w" ? "Чёрные выиграли" : "Белые выиграли";
}

function reasonOf({ reason }: SavedGame): string {
  if (!reason) return "";
  return SHORT[reason] ?? reason.charAt(0).toLowerCase() + reason.slice(1).replace(/\.$/, "");
}

/** Отчёт тяжёлый, и на первом экране он не нужен: отдельный файл. Не скачался — в следующий раз попробуем снова. */
let code: Promise<typeof import("./report")> | null = null;
/** Он же, когда уже здесь. */
let loaded: typeof import("./report") | null = null;
const loadReport = () =>
  (code ??= import("./report").then(
    (report) => (loaded = report),
    (error) => {
      code = null;
      throw error;
    },
  ));

/** Пока партия идёт, заранее загружает всё, что понадобится окну: после конца партии ничего не ждём. */
export function preloadFinish(): void {
  loadReport().catch(() => undefined);
}

type Ready = {
  report: Report | null;
  partial: boolean;
  /** Главная мысль, которую тренер уже сказал: другую окно не покажет. */
  said: string | null;
};
const NOTHING: Ready = { report: null, partial: false, said: null };
const useReady = create<Record<string, Ready>>(() => ({}));

/** Партия с другом кончается сначала на этом телефоне, а потом для сервера: итог может оказаться другим. */
const keyOf = ({ id, outcome, reason, moves }: SavedGame): string => [id, outcome, reason, moves.length].join();

/** Помним только последние партии: окно прошлых уже не откроют. */
function remember(key: string, patch: Partial<Ready>): void {
  const { [key]: known = NOTHING, ...rest } = useReady.getState();
  const next = { ...known, ...patch };
  if (next.report && next.said && next.report.headline !== next.said) next.report = { ...next.report, headline: next.said };
  useReady.setState({ ...Object.fromEntries(Object.entries(rest).slice(-3)), [key]: next }, true);
}

async function show(key: string, game: SavedGame): Promise<void> {
  const { prepareReport } = await loadReport();
  const report = await prepareReport(game);
  const known = useReady.getState()[key];
  // Полный отчёт успел раньше.
  if (known?.report && !known.partial) return;
  remember(key, { report, partial: ungraded(game).length > 0 });
}

async function prepare(key: string, game: SavedGame, holder?: Holder): Promise<void> {
  const late = setTimeout(() => void show(key, gradedSoFar(game)).catch(() => undefined), PATIENCE_MS);
  try {
    await show(key, await gradeFinished(game, holder));
  } finally {
    clearTimeout(late);
  }
}

const working = new Map<string, Promise<void>>();
/** Доводит законченную партию до отчёта. Повторный вызов присоединяется к начатому. holder — партия на экране, ей нужны оценки. */
export function settle(game: SavedGame, holder?: Holder): Promise<void> {
  const key = keyOf(game);
  const known = useReady.getState()[key];
  if (known?.report && !known.partial) return Promise.resolve();
  const begun = working.get(key);
  if (begun) return begun;
  const work = prepare(key, game, holder).finally(() => working.delete(key));
  working.set(key, work);
  return work;
}

/** Последние слова тренера: те же, что в окне итога. Если движок ещё не досмотрел партию, судим по оценённым ходам. */
export async function lastWords(game: SavedGame, holder?: Holder): Promise<string> {
  const key = keyOf(game);
  await Promise.race([settle(game, holder).catch(() => undefined), new Promise((resolve) => setTimeout(resolve, WORDS_MS))]);
  const report = useReady.getState()[key]?.report ?? (await loaded?.prepareReport(gradedSoFar(game)).catch(() => null));
  const said = report?.headline ?? OUTCOME_WORDS[game.outcome!];
  remember(key, { said });
  return said;
}

const compose = (title: string, reason: string, { report, partial }: Ready): Finish => ({ title, reason, report, ...(partial && { partial }) });
/** Что известно о законченной партии прямо сейчас. */
export const finishOf = (game: SavedGame): Finish => compose(titleOf(game), reasonOf(game), useReady.getState()[keyOf(game)] ?? NOTHING);

/** game — законченная партия или null, пока партия идёт. */
export function useFinish(game: SavedGame | null): Finish | null {
  const over = game?.outcome ? game : null;
  const key = over && keyOf(over);
  const ready = useReady((state) => (key && state[key]) || NOTHING);
  const latest = useRef(over);
  useEffect(() => {
    latest.current = over;
  });
  useEffect(() => {
    if (!key) return;
    let active = true;
    const start = (): void => {
      if (active) settle(latest.current!).catch(() => setTimeout(start, AGAIN_MS));
    };
    start();
    return () => {
      active = false;
    };
  }, [key]);

  // Экран собирает партию заново на каждый рендер, а окну незачем меняться вместе с ней.
  const title = over && titleOf(over);
  const reason = over && reasonOf(over);
  return useMemo(() => (title === null || reason === null ? null : compose(title, reason, ready)), [title, reason, ready]);
}
