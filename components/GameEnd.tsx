"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CLASS_LABEL } from "@/lib/engine/classify";
import type { Finish } from "@/lib/game/finish";
import { highlights } from "@/lib/game/highlights";
import { endKings } from "@/lib/game/kings";
import type { Report } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { CoachFace } from "./CoachFace";
import { Icon, StarDisc, Stopwatch } from "./icons";
import { MiniBoard } from "./MiniBoard";
import { classColor, MoveBadge } from "./MoveBadge";
import { Overlay } from "./Overlay";
import { BOARD_IMAGE, pieceImage } from "./PieceImage";

export type GameEndProps = {
  open: boolean;
  /** Крестик, Escape: назад к доске. */
  onClose: () => void;
  /** id кнопки, на которую вернётся фокус. */
  opener: string;
  game: SavedGame;
  finish: Finish;
  /** against — имя после слова «против»: «Гоши», «тренера». Не указано — имя как есть: ник не склоняют. */
  rival: { name: string; against?: string; face: ReactNode };
  /** Рейтинг игрока до и после партии с другом. Нет — на этом месте рейтинг самой партии из отчёта. */
  rating?: { before: number; after: number } | null;
  /** Что написать на месте рейтинга, если его нет: «Счёт 3,5 : 2», «Без рейтинга». */
  instead: string;
  /** Одна строка о реванше: «Anton зовёт на реванш», «Ждём ответа». null — строки нет, «против Anton» остаётся. */
  invitation?: string | null;
  /** Две кнопки над тренером: «Реванш» и «Новая партия». */
  actions: ReactNode;
  /** Адрес отчёта. null — партия ещё сохраняется, кнопка ждёт. */
  href: string | null;
  /** Окно сразу на месте, без длинного движения. Не указано — так открывается второй раз для той же партии. */
  calm?: boolean;
};

/** Столько окно не слушает нажатий: палец мог уже идти к доске. */
const DEAF_MS = 300;
/** Когда начинается каждая часть движения, мс от открытия. Само движение описано в globals.css. crash — король рухнул на доску. */
const AT = { title: 160, reason: 215, rival: 260, rating: 305, actions: 300, tiles: 620, crash: 805 };
const TILE_STEP = 60;
const FLY_MS = 560;
const COUNT_MS = 620;

/** Партия, итог которой уже показан с движением. */
let played: string | null = null;

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const at = (ms: number) => ({ "--at": `${ms}ms` }) as CSSProperties;
/** Слово крупное, пока помещается: размер считает globals.css. */
const fit = (text: string) => ({ "--len": text.length }) as CSSProperties;

/** Окно в конце партии: итог, последняя позиция, главная мысль тренера и дорога в отчёт. */
export function GameEnd(props: GameEndProps) {
  const { open, onClose, opener, game } = props;
  return (
    <Overlay open={open} onClose={onClose} label="Итог партии" id="game-end" opener={opener} anywhere>
      <Finale key={game.id} {...props} />
    </Overlay>
  );
}

function Finale({ onClose, game, finish, rival, rating, instead, invitation, actions, href, calm }: GameEndProps) {
  const { title, reason, report } = finish;
  // Пока оценены не все ходы, «Зевок 0» может быть неправдой: плитки ждут полного отчёта.
  const counted = finish.partial ? null : report;
  const [still] = useState(() => calm ?? played === game.id);
  const [opened] = useState(() => performance.now());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    played = game.id;
    const timer = setTimeout(() => setReady(true), DEAF_MS);
    return () => clearTimeout(timer);
  }, [game.id]);
  const [early] = useState(report !== null);
  const late = early ? "" : "animate-appear";
  const [whole] = useState(counted !== null);
  const whom = rival.against ?? rival.name;
  const clock = { opened, still };

  return (
    <div className="finale" data-play={still ? undefined : ""} data-ready={ready ? "" : undefined}>
      <div className="finale-ground" aria-hidden="true">
        <div className="finale-stone" style={{ "--stone": BOARD_IMAGE } as CSSProperties} />
      </div>
      <button type="button" aria-label="Закрыть" className="finale-close" onClick={onClose}>
        <Icon name="close" strokeWidth={2.8} className={`size-7 ${still ? "" : "animate-turn"}`} />
      </button>

      <div className="finale-body">
        <div className="finale-side">
          <div className="finale-head">
            <h2 className="finale-title rise" style={{ ...fit(title), ...at(AT.title) }}>{title}</h2>
            <p className="finale-reason rise" style={at(AT.reason)} data-testid="end-reason">{reason}</p>
            <div className="finale-rival rise" style={{ ...fit(invitation ?? `против ${whom}`), ...at(AT.rival) }}>
              <span aria-hidden="true">{rival.face}</span>
              <p aria-live="polite" data-testid="end-rival" className="flex min-w-0"><Against name={rival.name} whom={whom} invitation={invitation} /></p>
            </div>
          </div>
          <div className="finale-rating rise" style={at(AT.rating)} data-testid="end-rating">
            <Rating rating={rating} report={report} instead={instead} clock={clock} late={late} />
          </div>
          <EndBoard game={game} still={still} />
        </div>

        <div className="finale-side">
          <div className="finale-actions rise" style={at(AT.actions)} role="group" aria-label="Что дальше">{actions}</div>
          <div className="finale-coach">
            <CoachFace mood={report?.mood ?? "calm"} className="finale-face" />
            <div className="finale-bubble">
              <svg viewBox="0 0 12 14" className="absolute bottom-0 -left-[0.6875rem] w-3 text-paper" aria-hidden="true">
                <path d="M12 14V0C10 7 6 12 0 14z" fill="currentColor" />
              </svg>
              <p key={report?.headline} className={`${late} [--from-blur:4px] [--from-y:0.25rem]`} data-testid="end-words">
                {report?.headline ?? "Досматриваю последние ходы…"}
              </p>
            </div>
          </div>
          <Tiles report={counted} clock={clock} late={whole ? "" : "animate-appear"} />
          <div className={`finale-go transition-opacity duration-220 ${href ? "" : "opacity-70"}`}>
            {href ? <Link href={href} className={GO}>{GO_LABEL}</Link> : <button type="button" disabled className={GO}>{GO_LABEL}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

const GO = "btn btn-go btn-big w-full disabled:opacity-100";
const GO_LABEL = <><StarDisc className="size-[1.35em]" />Отчёт о партии</>;

/** «против Anton», а если есть новости о реванше — они. Длинный ник обрезается, слова после него видны всегда. */
function Against({ name, whom, invitation }: { name: string; whom: string; invitation?: string | null }) {
  const about = invitation?.startsWith(name) ? invitation.slice(name.length) : null;
  if (invitation && about === null) return <span key="news" className="animate-appear truncate">{invitation}</span>;
  return (
    <span key={about ?? "against"} className={`flex min-w-0 whitespace-pre ${about ? "animate-appear" : ""}`}>
      {about === null && <span className="text-ink/85">против </span>}
      <span className="truncate">{about === null ? whom : name}</span>
      {about}
    </span>
  );
}

type Clock = { opened: number; still: boolean };
/** late — как проявляется то, что пришло уже в открытое окно. Готовое сразу стоит на месте и появляется вместе со своим блоком. */
type Told = { report: Report | null; clock: Clock; late: string };

/** Число добегает до итога. Диктору его называют отдельно и один раз. */
function Count({ from, to, start, clock: { opened, still } }: { from: number; to: number; start: number; clock: Clock }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const span = node.current!;
    if (still || from === to || reduced()) return;
    // Отчёт мог прийти позже своей очереди: тогда число бежит сразу.
    const begin = Math.max(performance.now(), opened + start);
    let frame = 0;
    const step = (now: number) => {
      const left = 1 - Math.min(1, Math.max(0, (now - begin) / COUNT_MS));
      span.textContent = String(Math.round(to - (to - from) * left ** 3));
      if (left > 0) frame = requestAnimationFrame(step);
    };
    step(begin);
    return () => {
      cancelAnimationFrame(frame);
      span.textContent = String(to);
    };
  }, [from, to, start, opened, still]);
  // Место сразу под итоговое число: 9 → 10 ничего не двигает.
  return <span ref={node} className="inline-block text-right" style={{ minWidth: `${String(to).length}ch` }}>{to}</span>;
}

function Rating({ rating, report, instead, clock, late }: Pick<GameEndProps, "rating" | "instead"> & Told) {
  if (rating) {
    const gain = rating.after - rating.before;
    const sign = gain > 0 ? "+" : gain < 0 ? "−" : "";
    return (
      <>
        <span className="sr-only">Рейтинг {rating.after}, {gain > 0 ? "плюс" : gain < 0 ? "минус" : "изменение"} {Math.abs(gain)}. </span>
        <span aria-hidden="true" className="flex items-center gap-[0.35em]">
          <Stopwatch className="h-[1.3em]" />
          <span className="flex items-baseline gap-[0.25em]">
            <Count from={rating.before} to={rating.after} start={AT.rating} clock={clock} />{" "}
            <span className={`text-[0.6em] ${gain > 0 ? "text-go" : gain < 0 ? "text-alarm" : "text-muted"}`}>{sign}{Math.abs(gain)}</span>
          </span>
        </span>
      </>
    );
  }
  const own = report?.rating.player;
  if (report && !own) return <span className={`text-[0.72em] ${late}`}>{instead}</span>;
  return (
    <>
      <span className="sr-only">Рейтинг партии{own && ` ${own}`}. </span>
      <span aria-hidden="true" className="flex items-center gap-[0.4em]">
        <span className="text-[0.58em] font-semibold text-ink/85">Рейтинг партии</span>{" "}
        {own ? (
          <span key="own" className={late}><Count from={Math.round(own * 0.6)} to={own} start={AT.rating} clock={clock} /></span>
        ) : (
          <span key="wait" className="h-[0.8em] w-[3ch] rounded-md bg-ink/12" />
        )}
      </span>
    </>
  );
}

/** Последняя позиция. Доска прилетает с места большой, король проигравшего падает. */
function EndBoard({ game, still }: { game: SavedGame; still: boolean }) {
  const board = useRef<HTMLDivElement>(null);
  const last = game.moves.at(-1);
  const fen = last?.fen ?? game.startFen;
  const kings = endKings(game, fen);

  useEffect(() => {
    if (still || reduced()) return;
    let flight: Animation | undefined;
    let gone = false;
    // Окно показывает Overlay, и его эффект идёт после этого: до него размеров ещё нет.
    queueMicrotask(() => {
      if (gone) return;
      const node = board.current!;
      const to = node.getBoundingClientRect();
      const big = document.querySelector("[data-testid=board]")?.getBoundingClientRect();
      const seen = big && big.width > 0 && big.bottom > 0 && big.top < innerHeight;
      const from = seen
        ? { transform: `translate(${big.x + big.width / 2 - to.x - to.width / 2}px, ${big.y + big.height / 2 - to.y - to.height / 2}px) scale(${big.width / to.width})` }
        : { transform: "scale(1.4)", opacity: 0 };
      flight = node.animate([from, { transform: "none", opacity: 1 }], { duration: FLY_MS, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
    });
    return () => {
      gone = true;
      flight?.cancel();
    };
  }, [still]);

  return (
    <div className="finale-board">
      {game.outcome === "win" && !still && <Confetti />}
      <div ref={board} className="finale-square">
        <MiniBoard fen={fen} orientation={game.playerColor} lastMove={last && [last.uci.slice(0, 2), last.uci.slice(2, 4)]} kings={false} className="size-full rounded-[inherit]!" />
        {kings.map(({ piece, column, row, act, side }) => (
          <span key={piece} aria-hidden="true" className="absolute size-1/8" style={{ left: `${column * 12.5}%`, top: `${row * 12.5}%` }}>
            {act === "falls" && <span className="finale-fallen" />}
            <span data-act={act} className="finale-king" style={{ backgroundImage: pieceImage(piece), "--way": side } as CSSProperties} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** Клетки из-под доски: [в сторону, вверх, поворот], доли ширины доски и градусы. Цвета: своя доска, зелёный, бронза. */
const BITS = [
  [-72, -56, 210], [-58, -84, -160], [-43, -64, 130], [-31, -96, -220], [-17, -72, 180], [-5, -102, -140], [9, -68, 200], [21, -92, -190],
  [34, -62, 150], [47, -88, -230], [61, -58, -120], [74, -78, 240], [-84, -30, 170], [-66, -34, -150], [68, -32, 190], [86, -44, -210],
  [-52, -46, 120], [54, -40, -170],
] as const;

function Confetti() {
  return (
    <div className="finale-bits" aria-hidden="true">
      {BITS.map(([x, y, turn], i) => (
        <i
          key={x}
          style={{
            ...({ "--x": `${x}cqmin`, "--y": `${y}cqmin`, "--turn": `${turn}deg`, "--size": `${0.5 + (i % 3) * 0.125}rem` } as CSSProperties),
            animationDelay: `${AT.crash + (i % 4) * 15}ms`,
            background: i % 5 % 2 ? `${BOARD_IMAGE} 0 0 / 800% 800%` : i % 2 ? "var(--color-brass)" : "var(--color-go)",
          }}
        />
      ))}
    </div>
  );
}

/** Три плитки со счётом своих ходов. Пока отчёта нет, места под них уже заняты. */
function Tiles({ report, clock, late }: Told) {
  const tiles = useMemo(() => report && highlights(report), [report]);
  return (
    <ul className="finale-tiles">
      {[0, 1, 2].map((i) => {
        const tile = tiles?.[i];
        const start = AT.tiles + i * TILE_STEP;
        const label = tile && CLASS_LABEL[tile.cls].replace(" ход", "");
        return (
          <li key={i} className="finale-tile" style={at(start)}>
            {tile && label && (
              <div className={`${late} [--from-y:0]`} style={{ color: classColor(tile.cls), "--i": i } as CSSProperties}>
                <span className="sr-only">{label}: {tile.n}</span>
                <span aria-hidden="true" className="flex items-center justify-center gap-1.5 text-[1.25rem]/none font-extrabold tabular-nums">
                  <MoveBadge cls={tile.cls} size="1.35rem" />
                  <Count from={0} to={tile.n} start={start + 80} clock={clock} />
                </span>
                <span aria-hidden="true" className="finale-label" style={fit(label)}>{label}</span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
