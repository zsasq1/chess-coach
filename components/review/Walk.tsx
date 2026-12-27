"use client";

import { Chess, type Move } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lineToMoves, moveFromUci, parseUci, spokenMove, toUci, tryMove } from "@/lib/chess/notation";
import type { Mood } from "@/lib/coach/emotions";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import type { Analysis } from "@/lib/engine/uci";
import { THINK } from "@/lib/game/judge";
import { bestLine, showLine, signedScore, stepOf, type Line, type Report } from "@/lib/game/report";
import { coachWatched, fenBefore } from "@/lib/game/review";
import { useSettings } from "@/lib/game/settings";
import type { SavedGame } from "@/lib/game/types";
import type { BoardProps } from "../Board";
import { CoachBubble } from "../CoachBubble";
import { EvalBar } from "../EvalBar";
import { LazyBoard } from "../LazyBoard";
import { MoveBadge } from "../MoveBadge";
import { MoveList } from "../MoveList";
import { judgeRetry, type Verdict } from "./retry";
import { Stage, StepButton, Tool } from "./Stage";
import { useArrowKeys } from "./useArrowKeys";

type Speech = {
  cls?: MoveClass | null;
  title: string;
  score?: string;
  /** null — тренер ещё думает. */
  text: string | null;
};

type LineKind = "show" | "best";

/** Чем занята доска, если на ней не сама партия. */
type Mode =
  | { kind: "line"; of: LineKind; line: Line | null; moves: Move[]; ply: number }
  | { kind: "retry"; before: Promise<Analysis>; tried: Move | null; verdict: Verdict | null; say: Speech }
  | { kind: "problem"; text: string };

type Scene = Pick<BoardProps, "fen" | "lastMove" | "badge" | "arrows"> & { white: number; score: string; mood: Mood; say: Speech };

/** Пауза перед первым ходом варианта и между ходами. */
const FIRST_MS = 700;
const NEXT_MS = 1000;
/** Сколько видно неверный ход, прежде чем он вернётся. */
const WRONG_MS = 1100;
/** Прыжок к далёкому ходу: сначала видна позиция перед ним, потом сам ход. */
const JUMP_MS = 280;

const cap = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Разбор по ходам: партия, варианты движка и новая попытка — всё на одной доске. */
export function Walk({
  game, report, index, onIndex, onSkills, onDone,
}: {
  game: SavedGame;
  report: Report;
  /** −1 — начальная позиция. */
  index: number;
  onIndex: (index: number) => void;
  onSkills: (focus: string | null) => void;
  /** Разбор закончен: вернуться к отчёту. */
  onDone: () => void;
}) {
  const settings = useSettings();
  const step = useMemo(() => stepOf(game, report, index), [game, report, index]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [jump, setJump] = useState<number | null>(null);
  const task = useRef<AbortController | null>(null);
  const lines = useRef(new Map<string, Line>());
  const last = game.moves.length - 1;
  const next = report.keys.find((key) => key > index);

  // Ход могли сменить и снаружи, из окна навыков: вариант прошлого хода уже не нужен.
  const [seen, setSeen] = useState(index);
  if (seen !== index) {
    setSeen(index);
    setMode(null);
  }
  useEffect(() => () => task.current?.abort(), [index]);

  /** Новое занятие отменяет прежнее. */
  const begin = () => {
    task.current?.abort();
    task.current = new AbortController();
    return task.current.signal;
  };
  const leave = useCallback(() => {
    task.current?.abort();
    setMode(null);
  }, []);
  const go = useCallback(
    (to: number) => {
      leave();
      setJump(null);
      onIndex(Math.max(-1, Math.min(last, to)));
    },
    [leave, onIndex, last],
  );
  useArrowKeys(useCallback((by) => go(index + by), [go, index]));

  function forward() {
    if (next === undefined) return onDone();
    go(next);
    if (next > index + 1) setJump(next);
  }
  useEffect(() => {
    if (jump === null) return;
    const timer = setTimeout(() => setJump(null), JUMP_MS);
    return () => clearTimeout(timer);
  }, [jump]);

  function fail(error: unknown) {
    console.error(error);
    resetEngine();
    setMode({ kind: "problem", text: "Шахматный движок остановился. Попробуй ещё раз." });
  }

  async function play(of: LineKind) {
    const signal = begin();
    setMode({ kind: "line", of, line: null, moves: [], ply: 0 });
    const key = `${of}${index}`;
    try {
      const line = lines.current.get(key) ?? (await (of === "show" ? showLine : bestLine)(game, index, getEngine(), signal));
      if (signal.aborted) return;
      const moves = line ? lineToMoves(line.fen, line.moves) : [];
      if (!line || !moves.length) return setMode({ kind: "problem", text: "Здесь показать нечего: партия на этом закончилась." });
      lines.current.set(key, line);
      setMode({ kind: "line", of, line, moves, ply: 0 });
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }
  useEffect(() => {
    if (mode?.kind !== "line" || mode.ply >= mode.moves.length) return;
    const timer = setTimeout(() => setMode({ ...mode, ply: mode.ply + 1 }), mode.ply ? NEXT_MS : FIRST_MS);
    return () => clearTimeout(timer);
  }, [mode]);

  function retry() {
    const signal = begin();
    // Пока ученик думает, движок уже смотрит позицию: ответ придёт быстрее.
    const before = getEngine().analyse(fenBefore(game, index), { ...THINK, signal });
    before.catch(() => undefined);
    const played = spokenMove(moveFromUci(fenBefore(game, index), game.moves[index].uci)!);
    setMode({ kind: "retry", before, tried: null, verdict: null, say: { title: "Найди ход сильнее", text: `В партии было: ${played}. Сделай другой ход на доске.` } });
  }

  function attempt(from: string, to: string, promotion?: string): boolean {
    if (mode?.kind !== "retry") return false;
    const move = tryMove(new Chess(fenBefore(game, index)), { from, to, promotion } as never);
    if (!move) return false;
    void judge(mode, move);
    return true;
  }

  async function judge(current: Mode & { kind: "retry" }, move: Move) {
    const { signal } = task.current!;
    const record = game.moves[index];
    const repeat = toUci(move) === record.uci;
    try {
      setMode({ ...current, tried: move, verdict: null, say: { title: cap(spokenMove(move)), text: null } });
      const verdict = repeat
        ? { good: false, cls: record.cls!, white: record.white, score: step.score, title: "Так и было в партии", text: "Поищи другой ход." }
        : await judgeRetry({
            engine: getEngine(), fen: fenBefore(game, index), move, before: await current.before, best: step.best, was: step.score, bot: coachWatched(game), signal,
          });
      if (signal.aborted) return;
      const { good, cls, title, text, score } = verdict;
      setMode({ ...current, tried: move, verdict, say: { cls, title, text, score } });
      if (good) return;
      await new Promise((done) => setTimeout(done, WRONG_MS));
      if (!signal.aborted) setMode({ ...current, tried: null, verdict: null, say: { cls, title, text } });
    } catch (error) {
      if (!signal.aborted) fail(error);
    }
  }

  const scene = sceneOf();
  function sceneOf(): Scene {
    const record = game.moves[index];
    const at = (i: number) => ({ white: game.moves[i]?.white ?? 0.5, score: signedScore(game.moves[i]) });
    const played: Scene = {
      fen: record?.fen ?? game.startFen,
      lastMove: record ? { ...parseUci(record.uci), cls: record.cls } : null,
      badge: record?.cls ? { square: parseUci(record.uci).to, cls: record.cls } : null,
      arrows: [], ...at(index), mood: step.mood,
      say: { cls: step.cls, title: step.title, score: record && step.score, text: step.text },
    };
    if (!mode) return jump === index ? { ...played, fen: fenBefore(game, index), lastMove: null, badge: null } : played;
    if (mode.kind === "problem") return { ...played, say: { ...played.say, text: mode.text } };

    const start: Scene = { ...played, fen: fenBefore(game, index), lastMove: null, badge: null, ...at(index - 1) };
    if (mode.kind === "retry") {
      const { tried, verdict, say } = mode;
      if (!tried) return { ...start, say };
      return {
        ...start, say, fen: tried.after,
        lastMove: { from: tried.from, to: tried.to, wrong: verdict?.good === false, cls: verdict?.cls },
        badge: verdict && { square: tried.to, cls: verdict.cls },
        ...(verdict && { white: verdict.white, score: verdict.score }),
        ...(verdict?.good && { mood: "good_move" }),
      };
    }

    const { of, line, moves, ply } = mode;
    const text = line?.text ?? null;
    const shown = moves[ply - 1];
    const lastMove = shown ? { from: shown.from, to: shown.to } : null;
    if (of === "show") {
      return { ...played, say: { ...played.say, text }, ...(shown && { fen: shown.after, lastMove, badge: null }) };
    }
    const [first] = moves;
    return {
      ...start,
      fen: shown?.after ?? start.fen,
      lastMove: lastMove && { ...lastMove, cls: ply === 1 ? "best" : undefined },
      badge: ply === 1 ? { square: first.to, cls: "best" } : null,
      arrows: first && ply < 2 ? [{ from: first.from, to: first.to, kind: "hint" }] : [],
      say: { cls: "best", title: first ? `${cap(spokenMove(first))} — ${CLASS_LABEL.best.toLowerCase()}` : "Ищу лучший ход", score: start.score, text },
    };
  }

  const line = mode?.kind === "line" ? mode : null;
  const finished = line !== null && line.moves.length > 0 && line.ply === line.moves.length;
  const lineTool = (of: LineKind, label: string, disabled: boolean) => (
    <Tool glyph={of === "show" ? "show" : "best"} label={line?.of === of && finished ? "Повторить" : label} active={line?.of === of} disabled={disabled} onClick={() => void play(of)} />
  );
  // Пока идёт поиск хода, зелёная кнопка не зовёт дальше.
  const searching = mode?.kind === "retry" && !mode.verdict?.good;
  const { badges } = settings;

  return (
    <Stage
      bar={settings.evalBar && <EvalBar review white={scene.white} score={scene.score} orientation={game.playerColor} />}
      coach={
        <CoachBubble stage mood={scene.mood} name={settings.coachName} text="text-[0.8125rem]/[1.27] tall:text-sm/[1.25] coach-lg:text-[0.9375rem]/[1.27] wide:tall:text-[0.9375rem]/[1.27]">
          <Say {...scene.say} name={settings.coachName} />
        </CoachBubble>
      }
      board={
        <LazyBoard
          id="review"
          fen={scene.fen}
          orientation={game.playerColor}
          movable={mode?.kind === "retry" && !mode.tried ? game.playerColor : null}
          onMove={attempt}
          lastMove={scene.lastMove && { ...scene.lastMove, cls: badges ? scene.lastMove.cls : undefined }}
          badge={badges ? scene.badge : null}
          arrows={settings.arrows ? scene.arrows : []}
        />
      }
      moves={
        <div className="flex h-11 items-center px-1 wide:grid wide:h-full wide:grid-cols-2 wide:grid-rows-[minmax(0,1fr)_auto] wide:gap-x-2 wide:gap-y-3 wide:px-0" data-testid="moves">
          <StepButton to="back" disabled={index < 0} onClick={() => go(index - 1)} />
          <div className="flex min-w-0 flex-1 items-center max-wide:[mask-image:linear-gradient(to_right,transparent,#000_1.25rem,#000_calc(100%-1.25rem),transparent)] wide:relative wide:order-first wide:col-span-2 wide:h-full">
            <div className={`min-w-0 flex-1 wide:absolute wide:inset-0 ${line ? "max-wide:hidden" : ""}`}>
              <MoveList moves={game.moves} startFen={game.startFen} current={index} keys={report.keys} badges={badges} onSelect={go} />
            </div>
            {line && <LineStrip line={line} badges={badges} />}
          </div>
          <StepButton to="next" disabled={index >= last && !mode} onClick={() => go(index + 1)} />
        </div>
      }
    >
      {mode ? (
        <Tool glyph="undo" label="К партии" onClick={leave} />
      ) : step.skill ? (
        <Tool id="skills-button" glyph="star" label="Навыки" onClick={() => onSkills(step.skill)} />
      ) : (
        <Tool glyph="retry" label="Ещё раз" disabled={!step.canRetry} onClick={retry} />
      )}
      {lineTool("show", "Показать", !step.canShow)}
      {lineTool("best", "Лучший", !step.best)}
      <button type="button" className={`btn btn-big flex-[1.8] px-2 wide:flex-[1.5] text-lg transition-colors wide:h-14 wide:rounded-2xl ${searching ? "" : "btn-go"}`} onClick={forward}>
        {next === undefined ? "Готово" : "Далее"}
      </button>
    </Stage>
  );
}

/** Вариант движка в ленте. Подпись нужна, чтобы не принять его за ходы партии. */
function LineStrip({ line, badges }: { line: Mode & { kind: "line" }; badges: boolean }) {
  const moves = line.moves.map(({ san }, i) => ({ san, cls: line.of === "best" && i === 0 ? ("best" as const) : undefined }));
  return (
    <div className="flex min-w-0 flex-1 animate-appear items-center gap-1 pl-3 [--from-y:0] wide:absolute wide:inset-x-0 wide:bottom-0 wide:flex-col wide:items-stretch wide:rounded-lg wide:bg-ground wide:p-2 wide:shadow-[0_0_0_0.5rem_var(--color-panel)]">
      <span className="shrink-0 rounded-md bg-brass/18 px-2 py-1 text-[0.8125rem] leading-none font-bold text-brass wide:self-start">Вариант</span>
      <div className="min-w-0 flex-1 max-wide:[mask-image:linear-gradient(to_right,transparent,#000_1rem)]">
        {line.line && <MoveList label="Вариант" moves={moves} startFen={line.line.fen} current={line.ply - 1} keys={[0]} badges={badges} />}
      </div>
    </div>
  );
}

function Say({ cls, title, score, text, name }: Speech & { name: string }) {
  const box = useRef<HTMLDivElement>(null);
  // Новая реплика читается с начала, даже если прошлую прокрутили.
  useEffect(() => {
    box.current?.parentElement?.scrollTo(0, 0);
  }, [title, text]);
  return (
    <div ref={box} key={title} className="flex animate-appear flex-col [--from-blur:4px] [--from-y:0.25rem] [animation-duration:220ms] wide:gap-0.5">
      <div className="flex gap-1.5">
        {/* На телефоне значок и заголовок ростом ровно со строку: иначе целые строки не сошлись бы. */}
        {cls && <span className="shrink-0 max-wide:[&>svg]:size-[1lh]"><MoveBadge cls={cls} size="1.375em" /></span>}
        <div className="min-w-0 flex-1">
          {score && <span className="float-right ml-1.5 rounded-md bg-paper-ink/10 px-1.5 py-0.5 text-[0.875em] leading-none font-bold tabular-nums" data-testid="move-score">{score}</span>}
          {/* Тире не должно начинать строку. */}
          <h2 className="font-extrabold max-wide:leading-[inherit]!">{title.replaceAll(" —", "\u00a0—")}</h2>
        </div>
      </div>
      {text === null ? (
        <span className="flex h-[1lh] items-center gap-1.5" role="status" aria-label={`${name} думает`}>
          {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-1.5 rounded-full bg-paper-ink" style={{ animationDelay: `${i * 0.18}s` }} />)}
        </span>
      ) : (
        <p key={text} className="animate-appear [--from-blur:4px] [--from-y:0] [animation-duration:220ms]">{text}</p>
      )}
    </div>
  );
}
