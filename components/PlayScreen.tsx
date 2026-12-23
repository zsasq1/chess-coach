"use client";

import { DEFAULT_POSITION } from "chess.js";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { parseUci } from "@/lib/chess/notation";
import { CLASS_LABEL, isBad } from "@/lib/engine/classify";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { useData } from "@/lib/useData";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
import { CoachFace, preloadFaces } from "./CoachFace";
import { AskForm, Conversation, UNSURE_NOTE } from "./Conversation";
import { classColor, MoveBadge } from "./MoveBadge";
import { EvalBar } from "./EvalBar";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { Resign, useMenu } from "./Menu";
import { MoveList } from "./MoveList";
import { Overlay } from "./Overlay";
import { TopBar } from "./Page";
import { PieceImage } from "./PieceImage";
import { SetupPanel } from "./SetupPanel";

const POINTS = { win: 1, draw: 0.5, loss: 0 } as const;

export function PlayScreen() {
  const game = useGame();
  const settings = useSettings();
  const [view, setView] = useState<number | null>(null);
  const [chatting, setChatting] = useState(false);
  const closeChat = useCallback(() => setChatting(false), []);
  const { init, resign } = game;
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

  const setup = game.phase === "setup" || game.phase === "loading";
  const over = game.phase === "over";
  const playing = !setup && !over;
  // На телефоне «Сдаться» стоит в меню.
  useEffect(() => {
    useMenu.setState({ resign: playing ? resign : null });
    return () => useMenu.setState({ resign: null });
  }, [playing, resign]);

  const last = game.moves.length - 1;
  // Просмотр прошлых ходов: null — показываем текущую позицию, -1 — начальную.
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const move = game.moves[index];
  const fen = move?.fen ?? game.startFen;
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

  // Пока тренер думает, лицо не меняется: об этом говорят точки в облачке.
  const face = { mood: lastCoach?.mood ?? "calm", cue: lastCoach?.id } as const;

  if (setup) {
    return (
      <div className="mx-auto max-w-[78rem] wide:grid wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(21rem,26rem)] wide:gap-5 wide:p-5">
        <h1 className="sr-only">Партия с тренером</h1>
        <TopBar><p className="text-lg font-bold">Мой тренер</p></TopBar>
        <div className="hidden w-full max-w-[calc(var(--screen)-2.5rem)] place-self-center wide:block">
          <LazyBoard id="play" fen={game.startFen} orientation="w" movable={null} />
        </div>
        <section aria-label="Тренер" className="flex min-h-[calc(var(--screen)-var(--topbar))] flex-col gap-4 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] wide:min-h-0 wide:rounded-xl wide:bg-panel wide:p-5">
          {game.phase === "loading" ? (
            <CoachBubble mood="calm" name={settings.coachName} typing />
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
      className="mx-auto grid h-[max(var(--screen),34rem)] max-w-[84rem] grid-cols-1 wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] wide:gap-6 wide:p-5"
    >
      <h1 className="sr-only">Партия с тренером</h1>

      <section aria-label="Доска" className="mx-auto flex min-h-0 w-full flex-col wide:max-w-[max(24rem,calc(var(--screen)-13rem))] wide:justify-center">
        <TopBar>
          <p className="hidden text-lg font-bold tall:block" aria-hidden="true">Мой тренер</p>
          <div className="min-w-0 flex-1 text-[0.9375rem] tall:hidden">{moveList}</div>
        </TopBar>
        {/* Над доской: ходы и тренер. Длинная реплика растёт вверх, а доска стоит на месте. */}
        <div className="relative min-h-0 flex-1 wide:h-32 wide:flex-none">
          <div className="hidden px-2 text-[0.9375rem] tall:max-wide:block">{moveList}</div>
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-end">
           <div className="pointer-events-auto flex min-h-0 gap-3.5 bg-ground px-3 pb-1.5 wide:px-0 wide:pt-1 tall:pt-1 tall:pb-2.5">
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
                      // Новая реплика проявляется, растущий ответ не мигает.
                      <div key={lastCoach?.id} className="animate-appear [--from-blur:4px] [--from-y:0.25rem] [animation-duration:220ms]">
                        {questionIsFresh && <p className="mb-1 line-clamp-1 text-sm opacity-65">Ты: {question.text}</p>}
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
                      </div>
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

        <div className="flex h-16 shrink-0 items-center gap-2 px-3 tall:h-[4.25rem] wide:h-20! wide:gap-2.5 wide:px-0 max-wide:[&_.btn]:rounded-full">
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
              <div className={`min-w-0 flex-1 pl-0.5 leading-tight ${over ? "max-wide:hidden" : ""}`}>
                <p className="font-bold">Ты</p>
                <p className="truncate text-sm text-muted" aria-live="polite">{status}</p>
              </div>
              {!live ? (
                <button type="button" className="btn px-3" onClick={() => setView(null)}>К текущей позиции</button>
              ) : over ? (
                <>
                  <button type="button" className="btn px-3" onClick={game.leave}>Новая партия</button>
                  <Link href={`/review?id=${game.id}`} className="btn btn-go px-2 text-center max-wide:flex-1">Разобрать партию</Link>
                </>
              ) : (
                <>
                  <button type="button" className="btn px-4 wide:px-3" disabled={game.phase !== "player"} onClick={() => void game.hint()}>
                    <Icon name="hint" />
                    {game.hintStep === 0 ? "Подсказка" : game.hintStep === 1 ? "Какая фигура?" : "Показать ход"}
                  </button>
                  <button
                    type="button"
                    className="btn max-wide:size-11 max-wide:p-0 wide:px-3"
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

        <nav aria-label="Кнопки партии" className="flex shrink-0 gap-2 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] tall:pb-[max(0.75rem,env(safe-area-inset-bottom))] wide:hidden">
          <button
            type="button"
            id="chat-button"
            aria-label="Чат"
            aria-haspopup="dialog"
            aria-expanded={chatting}
            className="field flex min-w-0 flex-1 items-center gap-2 rounded-full text-muted"
            onClick={() => setChatting(true)}
          >
            <Icon name="chat" /> <span className="truncate">Спроси тренера…</span>
          </button>
          <Step icon="back" label="Назад" disabled={index < 0} onClick={() => go(index - 1)} />
          <Step icon="next" label="Вперёд" disabled={live} onClick={() => go(index + 1)} />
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
        <div className="flex min-h-0 flex-1 flex-col border-t border-line pt-3">
          <Conversation chat={game.chat} name={settings.coachName} />
        </div>
        <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />
        {!over && <Resign onResign={game.resign} />}
      </aside>

      <Overlay open={chatting} onClose={closeChat} label={`${settings.coachName}, разговор`} id="chat" opener="chat-button">
        <div className="sheet absolute inset-x-0 bottom-0 flex max-h-[78%] min-h-[45%] flex-col gap-3 rounded-t-3xl bg-ground px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_6rem_0_var(--color-ground)]">
          <div className="flex items-center gap-3">
            <CoachFace {...face} className="size-12 rounded-lg" />
            <h2 className="flex-1 truncate text-lg font-bold">{settings.coachName}</h2>
            <button type="button" className="grid size-11 place-items-center rounded-full text-muted" aria-label="Закрыть" onClick={closeChat}><Icon name="close" /></button>
          </div>
          <Conversation chat={game.chat} name={settings.coachName} />
          <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />
        </div>
      </Overlay>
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

/** Круглая кнопка: на ход назад или вперёд. */
function Step({ icon, label, disabled, onClick }: { icon: "back" | "next"; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn size-11 shrink-0 rounded-full p-0" aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}
