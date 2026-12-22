"use client";

import { DEFAULT_POSITION } from "chess.js";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { parseUci } from "@/lib/chess/notation";
import { CLASS_LABEL, isBad } from "@/lib/engine/classify";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { useData } from "@/lib/useData";
import { unlockVoice } from "@/lib/voice";
import { NAV } from "./AppShell";
import { CoachBubble } from "./CoachBubble";
import { CoachFace, preloadFaces } from "./CoachFace";
import { AskForm, Conversation, UNSURE_NOTE } from "./Conversation";
import { classColor, MoveBadge } from "./MoveBadge";
import { EvalBar } from "./EvalBar";
import { Icon, type IconName } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { MoveList } from "./MoveList";
import { PieceImage } from "./PieceImage";
import { SetupPanel } from "./SetupPanel";

const POINTS = { win: 1, draw: 0.5, loss: 0 } as const;

export function PlayScreen() {
  const game = useGame();
  const settings = useSettings();
  const [view, setView] = useState<number | null>(null);
  const [sheet, setSheet] = useState<"menu" | "chat" | null>(null);
  const { init } = game;
  const { data: series } = useData<{ player: number; coach: number }>(`/api/games?score=1&except=${game.id}`);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    // Сначала доска и движок, потом лица.
    const stop = new AbortController();
    const timer = setTimeout(() => void preloadFaces(stop.signal), 1500);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, []);

  const last = game.moves.length - 1;
  // Просмотр прошлых ходов: null — показываем текущую позицию, -1 — начальную.
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const move = game.moves[index];
  const fen = move?.fen ?? game.startFen;
  const setup = game.phase === "setup" || game.phase === "loading";
  const over = game.phase === "over";
  const lastCoach = game.chat.findLast((m) => m.from === "coach");
  const lastMessage = game.chat.at(-1);
  const question = game.answering || lastMessage?.from === "coach" ? game.chat.findLast((m) => m.from === "player") : null;
  const questionIsFresh = question && (game.answering || game.chat.at(-2) === question);
  const judged = game.moves.findLast((m) => m.by === "player");
  const waiting = game.typing || (game.answering && !(lastMessage?.from === "coach" && lastMessage.text)) || (game.phase === "judging" && !game.answering);

  const answered = live && move?.by === "coach" ? game.moves[index - 1] : null;
  // Если тренер побил фигуру на этом поле, значок оказался бы на его фигуре.
  const taken = answered?.uci.slice(2, 4) === move?.uci.slice(2, 4);
  const badgeMove = move?.by === "player" ? move : taken ? null : answered;

  const earned = over && game.outcome ? POINTS[game.outcome] : null;
  const score = series && {
    player: series.player + (earned ?? 0),
    coach: series.coach + (earned === null ? 0 : 1 - earned),
  };

  const go = (to: number) => setView(to >= last ? null : Math.max(-1, to));
  const ask = (text: string) => {
    unlockVoice();
    void game.ask(text);
  };
  const moveList = (
    <MoveList moves={game.moves} startFen={game.startFen} current={index} badges={settings.badges} onSelect={go} />
  );

  const busy = !game.problem && (waiting || game.phase === "coach");
  const face = {
    mood: game.problem ? "embarrassed" : busy ? "thinking" : (lastCoach?.mood ?? "calm"),
    cue: lastCoach?.id,
    loop: busy,
  } as const;

  if (setup) {
    return (
      <div className="mx-auto grid max-w-[78rem] grid-cols-1 gap-5 p-4 wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(21rem,26rem)] wide:p-5">
        <h1 className="sr-only">Партия с тренером</h1>
        <div className="hidden w-full max-w-[calc(var(--screen)-2.5rem)] place-self-center wide:block">
          <LazyBoard id="play" fen={game.startFen} orientation="w" movable={null} />
        </div>
        <section aria-label="Тренер" className="flex flex-col gap-4 wide:rounded-xl wide:bg-panel wide:p-5">
          {game.phase === "loading" ? (
            <CoachBubble mood="thinking" name={settings.coachName} typing />
          ) : (
            <SetupPanel onStart={({ color, level }) => game.start({ color, level })} />
          )}
          {game.saveProblem && <p role="status" className="text-sm text-brass">{game.saveProblem}</p>}
        </section>
      </div>
    );
  }

  const status = !live
    ? "Просмотр ходов"
    : game.phase === "player"
      ? "Твой ход"
      : game.phase === "mistake"
        ? "Пауза"
        : over
          ? "Партия окончена"
          : game.phase === "coach"
            ? "Ходит тренер"
            : "Смотрим ход";

  return (
    <div
      data-game
      className="mx-auto grid h-[max(var(--screen),34rem)] max-w-[84rem] grid-cols-1 wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] wide:gap-6 wide:p-5"
    >
      <h1 className="sr-only">Партия с тренером</h1>

      <section aria-label="Доска" className="mx-auto flex min-h-0 w-full flex-col wide:max-w-[max(24rem,calc(var(--screen)-13rem))] wide:justify-center">
        {/* Над доской: ходы и тренер. Длинная реплика растёт вверх, а доска стоит на месте. */}
        <div className="relative min-h-0 flex-1 wide:h-32 wide:flex-none">
          <div className="wide:hidden">
            <p className="hidden h-12 items-center justify-center gap-1.5 text-lg font-extrabold tall:flex" aria-hidden="true">
              <PieceImage piece="bN" className="size-8" /> Мой тренер
            </p>
            <div className="px-2 text-[0.9375rem]">{moveList}</div>
          </div>
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-end">
           <div className="pointer-events-auto flex min-h-0 gap-3.5 bg-ground px-3 pt-1 pb-2 wide:px-0 tall:pb-2.5">
            <Avatar score={score?.coach} className="w-14 self-end tall:w-[4.5rem] wide:w-[5.5rem]">
              <CoachFace {...face} className="w-full" />
            </Avatar>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex h-6 shrink-0 items-center gap-1.5 wide:h-7">
                <span className="truncate font-bold">{settings.coachName}</span>
                <span className="text-muted tabular-nums">({game.level})</span>
                <button
                  type="button"
                  className="-my-2 -mr-1 ml-auto grid size-10 place-items-center rounded-lg text-muted hover:text-ink"
                  aria-label={settings.voice ? "Выключить голос" : "Включить голос"}
                  title={settings.voice ? "Выключить голос" : "Включить голос"}
                  onClick={() => {
                    unlockVoice();
                    void settings.change({ voice: !settings.voice });
                  }}
                >
                  <Icon name={settings.voice ? "sound" : "mute"} />
                </button>
              </div>
              {game.problem ? (
                <div role="alert" className="flex items-center gap-2 rounded-lg bg-alarm/25 px-3 py-2 text-[0.9375rem] leading-tight">
                  <p className="flex-1">{game.problem}</p>
                  <button type="button" className="btn px-3" onClick={game.recover}>Продолжить</button>
                </div>
              ) : (
                <div className="relative mt-0.5 flex min-h-0 flex-1 flex-col rounded-xl rounded-bl-none bg-paper text-sm leading-[1.3] tall:text-[0.9375rem] text-paper-ink wide:text-base! wide:leading-snug">
                  <svg viewBox="0 0 12 14" className="absolute bottom-0 -left-[0.6875rem] w-3 text-paper" aria-hidden="true">
                    <path d="M12 14V0C10 7 6 12 0 14z" fill="currentColor" />
                  </svg>
                  <div aria-live="polite" data-testid="coach-bubble" className="scroll-cue min-h-0 flex-1 overflow-y-auto rounded-[inherit] px-3 py-1.5 tall:py-2">
                    {waiting ? (
                      <span className="flex h-5 items-center gap-1.5" role="status" aria-label={`${settings.coachName} думает`}>
                        {[0, 1, 2].map((i) => (
                          <span key={i} className="typing-dot size-2 rounded-full bg-paper-ink" style={{ animationDelay: `${i * 0.18}s` }} />
                        ))}
                      </span>
                    ) : (
                      <>
                        {questionIsFresh && <p className="mb-1 text-sm opacity-65">Ты: {question.text}</p>}
                        <p>
                          {judged?.cls && !questionIsFresh && live && (game.phase === "mistake" || (game.phase === "player" && !isBad(judged.cls))) && game.hintStep === 0 && (
                            <span className="mr-1 font-bold" style={{ color: `color-mix(in srgb, ${classColor(judged.cls)} 72%, black)` }}>
                              <span className="mr-1 inline-block align-[-0.2em]"><MoveBadge cls={judged.cls} size={17} /></span>
                              {CLASS_LABEL[judged.cls]}.
                            </span>
                          )}
                          {lastCoach?.text}
                        </p>
                        {lastCoach?.unsure && <p className="mt-1 text-sm font-medium text-[#8a5a00]">{UNSURE_NOTE}</p>}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
           </div>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-[max(18rem,calc(var(--screen)-16rem))] flex-col wide:max-w-none wide:flex-row wide:gap-2">
          {settings.evalBar && (
            <div className="wide:w-7 wide:shrink-0">
              <EvalBar white={move?.white ?? 0.5} score={move?.score ?? "0.0"} orientation={game.playerColor} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <LazyBoard
              id="play"
              fen={fen}
              orientation={game.playerColor}
              movable={live && game.phase === "player" ? game.playerColor : null}
              onMove={(from, to, promotion) => {
                setView(null);
                return game.play(from, to, promotion);
              }}
              lastMove={move ? parseUci(move.uci) : null}
              arrows={live && settings.arrows ? game.arrows : live ? game.arrows.filter((a) => a.kind === "hint") : []}
              hintSquare={live ? game.hintSquare : null}
              badge={settings.badges && badgeMove?.cls && badgeMove.fen ? { square: badgeMove.uci.slice(2, 4), cls: badgeMove.cls } : null}
            />
          </div>
        </div>

        <div className="flex h-[4.25rem] shrink-0 items-center gap-2.5 px-3 wide:h-20 wide:px-0">
          {live && game.phase === "mistake" ? (
            <div className="grid flex-1 grid-cols-[1.35fr_1fr_1fr] gap-2 text-[0.9375rem] wide:text-base">
              <button type="button" className="btn btn-go min-h-13 px-2" onClick={game.takeBack}>
                <Icon name="undo" /> Вернуть ход
              </button>
              <button type="button" className="btn px-2" onClick={() => void game.hint()}>Подсказка</button>
              <button type="button" className="btn px-2" onClick={game.playOn}>Играть дальше</button>
            </div>
          ) : (
            <>
              <Avatar score={score?.player} className="w-11 wide:w-14">
                <span className="block bg-[#c9c8c2] p-1"><PieceImage piece={`${game.playerColor}P`} className="aspect-square w-full" /></span>
              </Avatar>
              <div className={`min-w-0 flex-1 leading-tight ${over ? "max-wide:hidden" : ""}`}>
                <p className="font-bold">Ты</p>
                <p className="truncate text-sm text-muted" aria-live="polite">{status}</p>
              </div>
              {!live ? (
                <button type="button" className="btn px-3" onClick={() => setView(null)}>К текущей позиции</button>
              ) : over ? (
                <>
                  <button type="button" className="btn px-3 max-wide:flex-1" onClick={game.leave}>Новая партия</button>
                  <Link href={`/review?id=${game.id}`} className="btn btn-go px-3 text-center max-wide:flex-1">Разобрать партию</Link>
                </>
              ) : (
                <>
                  <button type="button" className="btn px-3" disabled={game.phase !== "player"} onClick={() => void game.hint()}>
                    <Icon name="hint" />
                    {game.hintStep === 0 ? "Подсказка" : game.hintStep === 1 ? "Какая фигура?" : "Показать ход"}
                  </button>
                  <button
                    type="button"
                    className="btn px-3"
                    aria-label="Вернуть ход"
                    title="Вернуть ход"
                    disabled={!judged || game.phase === "judging"}
                    onClick={game.takeBack}
                  >
                    <Icon name="undo" />
                    <span className="hidden wide:inline">Вернуть ход</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
        {game.saveProblem && <p role="status" className="px-3 pb-2 text-sm text-brass">{game.saveProblem}</p>}

        <nav aria-label="Кнопки партии" className="grid shrink-0 grid-cols-4 bg-panel pb-[env(safe-area-inset-bottom)] wide:hidden">
          <Tool icon="menu" label="Меню" onClick={() => setSheet("menu")} />
          <Tool icon="chat" label="Чат" onClick={() => setSheet("chat")} />
          <Tool icon="back" label="Назад" disabled={index < 0} onClick={() => go(index - 1)} />
          <Tool icon="next" label="Вперёд" disabled={live} onClick={() => go(index + 1)} />
        </nav>
      </section>

      {/* На компьютере ходы и разговор стоят рядом с доской. */}
      <aside aria-label="Ходы и разговор" className="hidden min-h-0 flex-col gap-3 rounded-xl bg-panel p-4 wide:flex">
        <h2 className="truncate font-semibold">{game.opening ?? (game.startFen === DEFAULT_POSITION ? "Ходы" : "Игра с позиции")}</h2>
        <div className="min-h-0 flex-1">{moveList}</div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn" disabled={index < 0} onClick={() => go(index - 1)}><Icon name="back" /> Назад</button>
          <button type="button" className="btn" disabled={live} onClick={() => go(index + 1)}>Вперёд <Icon name="next" /></button>
        </div>
        <div className="min-h-0 flex-1 border-t border-line pt-3">
          <Conversation chat={game.chat} name={settings.coachName} />
        </div>
        <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />
        {!over && <Resign onResign={game.resign} />}
      </aside>

      {sheet && (
        <Sheet title={sheet === "chat" ? settings.coachName : "Меню"} face={sheet === "chat" && <CoachFace {...face} className="size-14 rounded-md" />} tall={sheet === "chat"} onClose={() => setSheet(null)}>
          {sheet === "chat" ? (
            <>
              <div className="min-h-0 flex-1"><Conversation chat={game.chat} name={settings.coachName} /></div>
              <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />
            </>
          ) : (
            <>
              <ul className="grid grid-cols-2 gap-2">
                {NAV.filter(({ href }) => href !== "/").map(({ href, label, icon }) => (
                  <li key={href}><Link href={href} className="btn w-full justify-start"><Icon name={icon} /> {label}</Link></li>
                ))}
              </ul>
              {!over && <Resign onResign={() => { setSheet(null); game.resign(); }} />}
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}

/** Портрет со счётом всех партий внизу. */
function Avatar({ score, className, children }: { score?: number; className: string; children: ReactNode }) {
  return (
    <div className={`shrink-0 overflow-hidden rounded-md ${className}`}>
      {children}
      <span className="block bg-[#55524e] text-center text-xs leading-4 font-bold tabular-nums" title="Счёт всех партий">
        <span className="sr-only">Счёт: </span>
        {score === undefined ? "\u00a0" : score.toFixed(1)}
      </span>
    </div>
  );
}

function Tool({ icon, label, disabled, onClick }: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="flex h-13 flex-col items-center justify-center text-xs tall:h-14 font-semibold text-ink/80 disabled:opacity-40" disabled={disabled} onClick={onClick}>
      <Icon name={icon} width="1.75em" height="1.75em" />
      {label}
    </button>
  );
}

function Resign({ onResign }: { onResign: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn w-full" onClick={() => setAsking(true)}><Icon name="flag" /> Сдаться</button>;
  }
  return (
    <div className="rounded-lg bg-raised p-3">
      <p className="mb-2 font-semibold">Закончить партию и сдаться?</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn bg-alarm text-[#2a0a05]" onClick={onResign}>Сдаться</button>
        <button type="button" className="btn" onClick={() => setAsking(false)}>Отмена</button>
      </div>
    </div>
  );
}

/** Панель, которая на телефоне выдвигается снизу. */
function Sheet({ title, face, tall, onClose, children }: { title: string; face?: ReactNode; tall: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50 wide:hidden" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        className={`flex flex-col gap-3 rounded-t-2xl bg-panel p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] ${tall ? "h-[72dvh]" : ""}`}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.key === "Escape" && onClose()}
      >
        <div className="flex items-center gap-3">
          {face}
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" className="btn px-3" aria-label="Закрыть" onClick={onClose}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
