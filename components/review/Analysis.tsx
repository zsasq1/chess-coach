"use client";

import { Chess, type Color, type Move } from "chess.js";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { lineToMoves, parseUci, toUci, tryMove } from "@/lib/chess/notation";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import { expectedPoints, formatScore, type Score } from "@/lib/engine/score";
import type { EngineLine, SearchOptions } from "@/lib/engine/uci";
import { signedScore } from "@/lib/game/report";
import { useSettings } from "@/lib/game/settings";
import type { SavedGame } from "@/lib/game/types";
import { EvalBar } from "../EvalBar";
import { LazyBoard } from "../LazyBoard";
import { MoveList } from "../MoveList";
import { San } from "../San";
import { Stage, Tool } from "./Stage";
import { useArrowKeys } from "./useArrowKeys";

/** Сначала быстрый ответ, потом всё точнее. После последнего захода движок отдыхает. */
const LOOKS: SearchOptions[] = [
  { depth: 9, movetime: 150 },
  { depth: 14, movetime: 700 },
  { depth: 18, movetime: 2500 },
  { depth: 22, movetime: 7000 },
];
const LINES = 3;
/** Сколько полуходов продолжения показать после первого хода. */
const TAIL = 6;

type Found = { fen: string; lines: EngineLine[] };
type Evaluation = { white: number; score: string };

const NEVER: number[] = [];

function evaluate(line: Score, turn: Color): Evaluation {
  const white = turn === "w" ? expectedPoints(line) : 1 - expectedPoints(line);
  return { white, score: signedScore({ white, score: formatScore(line) }) };
}

/** Чем закончилась партия на доске. null — ещё можно ходить. */
function ending(chess: Chess): (Evaluation & { text: string }) | null {
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) {
    const black = chess.turn() === "w";
    return { white: black ? 0 : 1, score: "мат", text: `Мат. Победа ${black ? "чёрных" : "белых"}.` };
  }
  const why = chess.isStalemate() ? "Пат: ходить нечем, а шаха нет. Это ничья." : chess.isInsufficientMaterial() ? "Ничья: для мата не хватает фигур." : "Ничья: 50 ходов без взятий и ходов пешками.";
  return { white: 0.5, score: "0.0", text: why };
}

/** Свободный анализ с позиции после хода index: можно ходить за обе стороны. */
export function Analysis({ game, index }: { game: SavedGame; index: number }) {
  const { evalBar, arrows } = useSettings();
  const record = game.moves[index];
  const start = record?.fen ?? game.startFen;
  const [moves, setMoves] = useState<Move[]>([]);
  const [at, setAt] = useState(-1);
  const [orientation, setOrientation] = useState<Color>(game.playerColor);
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);

  const fen = moves[at]?.after ?? start;
  const end = ending(new Chess(fen));
  const over = end !== null;

  useEffect(() => {
    if (over || failed) return;
    const stop = new AbortController();
    (async () => {
      for (const limits of LOOKS) {
        const { lines } = await getEngine().analyse(fen, { ...limits, multiPv: LINES, signal: stop.signal });
        if (stop.signal.aborted) return;
        setFound({ fen, lines });
      }
    })().catch((error: unknown) => {
      if (stop.signal.aborted) return;
      console.error(error);
      setFailed(true);
    });
    return () => stop.abort();
  }, [fen, over, failed]);

  const go = useCallback((to: number) => setAt(Math.max(-1, Math.min(moves.length - 1, to))), [moves.length]);
  useArrowKeys(useCallback((by) => go(at + by), [go, at]));

  function play(from: string, to: string, promotion?: string): boolean {
    const move = tryMove(new Chess(fen), { from, to, promotion } as never);
    if (!move) return false;
    // Тот же ход, что уже есть в ленте, продолжения не стирает.
    if (!moves[at + 1] || toUci(moves[at + 1]) !== toUci(move)) setMoves([...moves.slice(0, at + 1), move]);
    setAt(at + 1);
    return true;
  }

  const fresh = found?.fen === fen;
  const top = found?.lines[0];
  // Пока новой оценки нет, шкала стоит на прежней.
  const { white, score } = end ?? (top ? evaluate(top, new Chess(found.fen).turn()) : { white: record?.white ?? 0.5, score: signedScore(record) });
  const best = fresh && !over && top ? parseUci(top.pv[0]) : null;
  const shown = moves[at];

  return (
    <Stage
      bar={evalBar && <EvalBar review white={white} score={score} orientation={orientation} />}
      coach={
        <section aria-label="Лучшие ходы" className="h-full w-full overflow-hidden rounded-xl bg-panel wide:bg-ground/60">
          {failed ? (
            <Notice>
              <p>Шахматный движок остановился.</p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  resetEngine();
                  setFailed(false);
                }}
              >
                Запустить снова
              </button>
            </Notice>
          ) : end ? (
            <Notice><p className="animate-appear text-lg/snug font-bold" role="status">{end.text}</p></Notice>
          ) : (
            <Lines found={found} fresh={fresh} onPlay={(move) => play(move.from, move.to, move.promotion)} />
          )}
        </section>
      }
      board={
        <LazyBoard
          id="analysis"
          fen={fen}
          orientation={orientation}
          movable="both"
          onMove={play}
          lastMove={shown ? { from: shown.from, to: shown.to } : record ? parseUci(record.uci) : null}
          arrows={arrows && best ? [{ from: best.from, to: best.to, kind: "hint" }] : []}
        />
      }
      moves={
        <div className="flex h-11 items-center wide:h-full wide:items-stretch" data-testid="moves">
          {moves.length ? (
            <div className="min-w-0 flex-1 max-wide:[mask-image:linear-gradient(to_right,transparent,#000_2rem,#000_calc(100%-2rem),transparent)]">
              <MoveList label="Мои ходы" moves={moves} startFen={start} current={at} keys={NEVER} onSelect={go} />
            </div>
          ) : (
            <p className="flex-1 text-center text-[0.9375rem] text-muted wide:self-center">Ходи за белых и за чёрных</p>
          )}
        </div>
      }
    >
      <Tool glyph="first" label="Сначала" disabled={at < 0} onClick={() => go(-1)} />
      <Tool glyph="flip" label="Перевернуть" spoken="Перевернуть доску" onClick={() => setOrientation(orientation === "w" ? "b" : "w")} />
      <Tool glyph="back" label="Назад" spoken="Ход назад" hold disabled={at < 0} onClick={() => go(at - 1)} />
      <Tool glyph="next" label="Вперёд" spoken="Ход вперёд" hold disabled={at >= moves.length - 1} onClick={() => go(at + 1)} />
    </Stage>
  );
}

const Notice = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-balance">{children}</div>
);

/** Три лучших хода: строки, а на низком экране — три плитки в ряд. Нажатие делает ход на доске. */
function Lines({ found, fresh, onPlay }: { found: Found | null; fresh: boolean; onPlay: (move: Move) => void }) {
  if (!found) {
    return (
      <div role="status" aria-label="Движок думает" className="flex h-full items-center justify-center gap-1.5">
        {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-2 rounded-full bg-muted" style={{ animationDelay: `${i * 0.18}s` }} />)}
      </div>
    );
  }
  const turn = new Chess(found.fen).turn();
  return (
    // Строки прошлой позиции бледнеют, но не исчезают: иначе блок мигал бы на каждом ходе.
    <ol className={`flex h-full divide-line/50 transition-opacity duration-200 not-tall:divide-x tall:flex-col tall:divide-y ${fresh ? "" : "opacity-40"}`}>
      {found.lines.map((line, i) => {
        const [first, ...tail] = lineToMoves(found.fen, line.pv, TAIL + 1);
        if (!first) return null;
        const { white, score } = evaluate(line, turn);
        return (
          <li key={i} className="min-h-0 min-w-0 flex-1">
            <button
              type="button"
              disabled={!fresh}
              aria-label={`Сделать ход ${first.san}, оценка ${score}`}
              onClick={() => onPlay(first)}
              className="flex size-full overflow-hidden text-left transition-colors hover:bg-raised/60 active:bg-raised not-tall:flex-col not-tall:justify-center not-tall:gap-1 not-tall:px-2.5 tall:items-center tall:gap-2.5 tall:px-2.5"
            >
              <span className="flex shrink-0 items-center gap-2 not-tall:flex-row-reverse not-tall:justify-between tall:gap-2.5">
                <span className={`rounded-md py-1 text-center text-[0.8125rem] leading-none font-bold tabular-nums not-tall:px-1.5 tall:w-13 ${white >= 0.5 ? "bg-paper text-paper-ink" : "bg-[#454340] text-paper"}`}>{score}</span>
                <b className="text-[1.0625rem] leading-none whitespace-nowrap"><San san={first.san} outline={turn === "b"} /></b>
              </span>
              <span className="min-w-0 flex-1 text-[0.9375rem] text-muted not-tall:line-clamp-2 not-tall:flex-none not-tall:text-xs/snug tall:overflow-hidden tall:whitespace-nowrap tall:[mask-image:linear-gradient(to_right,#000_calc(100%-2rem),transparent)]">
                {tail.map((move, ply) => (
                  <span key={ply} className="mr-1.5 inline-block">
                    {move.color === "w" && <span className="mr-0.5 text-[0.85em] opacity-70">{move.before.split(" ")[5]}.</span>}
                    <San san={move.san} outline={move.color === "b"} />
                  </span>
                ))}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
