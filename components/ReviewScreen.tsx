"use client";

import { Chess } from "chess.js";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { moveFromUci, parseUci, spokenMove } from "@/lib/chess/notation";
import { api } from "@/lib/client";
import type { SquareArrow } from "@/lib/coach/facts";
import type { ReviewSummary } from "@/lib/coach/schema";
import { getEngine } from "@/lib/engine/browser";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { expectedPoints } from "@/lib/engine/score";
import { classCounts, fenBefore, keyMoments, OUTCOME_LABEL, ownSummary, reviewInput, type Moment } from "@/lib/game/review";
import { useSettings } from "@/lib/game/settings";
import type { MoveRecord, SavedGame } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { CoachBubble } from "./CoachBubble";
import { classColor, MoveBadge } from "./MoveBadge";
import { EvalBar } from "./EvalBar";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { MoveList } from "./MoveList";
import { Loading, PageBody, Problem } from "./Page";
import { PuzzleBoard, type PuzzleTask } from "./PuzzleBoard";

const ORDER: MoveClass[] = ["brilliant", "great", "best", "excellent", "good", "book", "forced", "inaccuracy", "miss", "mistake", "blunder"];

export function ReviewScreen() {
  const id = useSearchParams().get("id") ?? "";
  const { data: game, error, reload } = useData<SavedGame>(`/api/games/${id || "not-found"}`);
  if (error) return <PageBody title="Разбор партии"><Problem text={error} onRetry={reload} /></PageBody>;
  if (!game) return <PageBody title="Разбор партии"><Loading /></PageBody>;
  if (game.moves.length === 0) return <PageBody title="Разбор партии"><p>В этой партии нет ходов.</p></PageBody>;
  return <Review game={game} />;
}

/** Ход засчитывается, если он почти не уступает лучшему. */
async function goodEnough(fen: string, uci: string): Promise<boolean> {
  const move = moveFromUci(fen, uci);
  if (!move) return false;
  const [best, reply] = await Promise.all([
    getEngine().analyse(fen, { depth: 14, movetime: 800 }),
    getEngine().analyse(move.after, { depth: 14, movetime: 800 }),
  ]);
  if (!best.lines[0]) return false;
  const after = reply.lines[0] ? 1 - expectedPoints(reply.lines[0]) : new Chess(move.after).isCheckmate() ? 1 : 0.5;
  return expectedPoints(best.lines[0]) - after < 0.05;
}

function Review({ game }: { game: SavedGame }) {
  const { coachName, evalBar } = useSettings();
  const [index, setIndex] = useState(game.moves.length - 1);
  const [retry, setRetry] = useState<Moment | null>(null);
  const [summary, setSummary] = useState<ReviewSummary | null>(game.summary);
  const moments = useMemo(() => keyMoments(game), [game]);
  const counts = useMemo(() => classCounts(game.moves), [game]);
  const last = game.moves.length - 1;

  useEffect(() => {
    if (game.summary || !game.outcome) return;
    let active = true;
    api<{ summary: ReviewSummary | null }>("/api/coach/review", { json: reviewInput(game) })
      .then(async ({ summary: written }) => {
        if (!active) return;
        setSummary(written ?? ownSummary(game));
        if (!written) return;
        const { playerColor, level, startFen, moves, chat, outcome, reason, opening, accuracy } = game;
        await api(`/api/games/${game.id}`, {
          method: "PUT",
          json: { playerColor, level, startFen, moves, chat, outcome, reason, opening, accuracy, summary: written },
        });
      })
      .catch(() => active && setSummary((current) => current ?? ownSummary(game)));
    return () => {
      active = false;
    };
  }, [game]);

  const go = useCallback((to: number) => setIndex(Math.max(-1, Math.min(last, to))), [last]);
  useEffect(() => {
    if (retry) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest("input, textarea")) return;
      if (event.key === "ArrowLeft") setIndex((i) => Math.max(-1, i - 1));
      if (event.key === "ArrowRight") setIndex((i) => Math.min(last, i + 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last, retry]);

  const move: MoveRecord | undefined = game.moves[index];
  const fen = move?.fen ?? game.startFen;
  const best = move?.best && move.best !== move.uci ? moveFromUci(fenBefore(game, index), move.best) : null;
  const arrows: SquareArrow[] = best && (move.loss ?? 0) >= 0.05 ? [{ from: best.from, to: best.to, kind: "hint" }] : [];

  if (retry) {
    const task: PuzzleTask = {
      id: `retry-${retry.index}`,
      fen: retry.fen,
      solution: [retry.move.best ?? retry.move.uci],
      intro: `Ход ${retry.moveNumber}. В партии было: ${retry.spoken}. Найди ход сильнее.`,
    };
    return (
      <PageBody title="Попробуй ещё раз" back={{ onClick: () => setRetry(null), label: "К разбору" }} fit>
        <PuzzleBoard task={task} judge={goodEnough} onNext={() => setRetry(null)} nextLabel="Вернуться к разбору" />
      </PageBody>
    );
  }

  const outcome = game.outcome ? OUTCOME_LABEL[game.outcome] : "Партия не закончена";
  return (
    <PageBody
      title="Разбор партии"
      back={{ href: "/games", label: "Все партии" }}
      aside={<span className="font-semibold">{outcome}</span>}
    >
      <p className="mb-4 text-muted wide:-mt-3">{game.reason} {game.opening}</p>
      <div className="grid grid-cols-1 gap-6 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
        <div className="mx-auto flex w-full max-w-[min(100%,calc(var(--screen)-13rem))] flex-col gap-3 wide:max-w-[calc(var(--screen)-15rem)]">
          <div className="flex flex-col max-wide:-mx-4 wide:flex-row wide:gap-2">
            {evalBar && (
              <div className="wide:w-7 wide:shrink-0">
                <EvalBar white={move?.white ?? 0.5} score={move?.score ?? "0.0"} orientation={game.playerColor} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <LazyBoard
                id="review"
                fen={fen}
                orientation={game.playerColor}
                movable={null}
                lastMove={move ? parseUci(move.uci) : null}
                arrows={arrows}
                badge={move?.cls ? { square: move.uci.slice(2, 4), cls: move.cls } : null}
              />
            </div>
          </div>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2">
            <button type="button" className="btn btn-big px-4 wide:px-3" aria-label="Предыдущий ход" disabled={index < 0} onClick={() => go(index - 1)}><Icon name="back" /></button>
            <p className="min-h-12 text-center text-sm">
              {move?.cls ? <b>{CLASS_LABEL[move.cls]}. </b> : null}
              {move?.notes?.[0] ?? ""} {arrows.length ? `Сильнее: ${spokenMove(best!)}.` : ""}
            </p>
            <button type="button" className="btn btn-big px-4 wide:px-3" aria-label="Следующий ход" disabled={index >= last} onClick={() => go(index + 1)}><Icon name="next" /></button>
          </div>
          <Graph game={game} index={index} onSelect={go} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <CoachBubble mood={summary && game.outcome === "win" ? "victory" : "calm"} name={coachName} typing={!summary && Boolean(game.outcome)}>
            {summary && (
              <div className="flex flex-col gap-2">
                <p>{summary.good}</p>
                <p>{summary.mistake}</p>
                <p>{summary.practice}</p>
              </div>
            )}
          </CoachBubble>

          <div className="flex items-end gap-6">
            {game.accuracy !== null && (
              <p><span className="block text-5xl leading-none font-extrabold tabular-nums">{Math.round(game.accuracy)}%</span><span className="text-muted">точность</span></p>
            )}
            <ul className="flex flex-1 flex-wrap gap-x-3 gap-y-1.5">
              {ORDER.filter((cls) => counts[cls]).map((cls) => (
                <li key={cls} className="flex items-center gap-1 font-semibold tabular-nums"><MoveBadge cls={cls} size={20} />{counts[cls]}</li>
              ))}
            </ul>
          </div>

          <section>
            <h2 className="mb-2 text-xl font-bold">Ключевые моменты</h2>
            {moments.length === 0 && <p className="text-muted">Серьёзных ошибок в этой партии нет.</p>}
            <ul className="flex flex-col gap-4">
              {moments.map((moment) => (
                <li key={moment.index}>
                  <button type="button" className="flex w-full items-center gap-2 text-left font-semibold hover:underline max-wide:min-h-11" onClick={() => go(moment.index)}>
                    <MoveBadge cls={moment.move.cls!} />Ход {moment.moveNumber}: {moment.spoken}
                  </button>
                  <p className="mt-0.5 text-muted">{moment.notes.join(" ")}</p>
                  <button type="button" className="btn mt-2 wide:min-h-10" onClick={() => setRetry(moment)}>Попробовать ещё раз</button>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2 className="mb-2 text-xl font-bold">Ходы</h2>
            <div className="wide:h-64"><MoveList moves={game.moves} startFen={game.startFen} current={index} onSelect={go} /></div>
          </section>
          <Link href="/" className="btn btn-go btn-big">Сыграть ещё</Link>
        </div>
      </div>
    </PageBody>
  );
}

/** График шансов: светлая часть — белые. */
function Graph({ game, index, onSelect }: { game: SavedGame; index: number; onSelect: (index: number) => void }) {
  const points = [0.5, ...game.moves.map((move) => move.white)];
  const x = (i: number) => (i / Math.max(1, points.length - 1)) * 100;
  const y = (value: number) => (1 - value) * 30;
  const path = points.map((value, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(value).toFixed(2)}`).join("");
  return (
    <figure>
      <div className="relative h-24 cursor-pointer overflow-hidden rounded-md bg-[#161514]"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onSelect(Math.round(((event.clientX - box.left) / box.width) * (points.length - 1)) - 1);
        }}
      >
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="absolute inset-0 size-full" role="img" aria-label="График оценки по ходам партии">
          <path d={`${path}L100 30L0 30z`} fill="var(--color-paper)" />
          <path d="M0 15H100" stroke="#8f8c86" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <path d={`M${x(index + 1)} 0V30`} stroke="var(--color-brass)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {game.moves.map((move, i) =>
          move.by === "player" && move.cls && (move.loss ?? 0) >= 0.1 ? (
            <span
              key={i}
              className="absolute size-3 -translate-1/2 rounded-full border-2 border-[#171b18]"
              style={{ left: `${x(i + 1)}%`, top: `${(y(move.white) / 30) * 100}%`, background: classColor(move.cls) }}
            />
          ) : null,
        )}
      </div>
      <figcaption className="mt-1 text-sm text-muted">Чем больше светлого, тем лучше у белых. Точки отмечают твои ошибки.</figcaption>
    </figure>
  );
}
