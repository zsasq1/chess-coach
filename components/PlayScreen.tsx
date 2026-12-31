"use client";

import { DEFAULT_POSITION } from "chess.js";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { botOf } from "@/lib/bots";
import { parseUci } from "@/lib/chess/notation";
import { lookAhead } from "@/lib/chess/premove";
import { ignoreEcho } from "@/lib/echo";
import { CLASS_LABEL } from "@/lib/engine/classify";
import { syncReturning } from "@/lib/game/returning";
import { useSettings } from "@/lib/game/settings";
import { canMove, endOf, planFrom, setAway, useBotGame, useGame } from "@/lib/game/store";
import { STYLE_WORDS } from "@/lib/game/styles";
import { STATIC } from "@/lib/site";
import { useData } from "@/lib/useData";
import { stopSpeaking, unlockVoice } from "@/lib/voice";
import { BotFace } from "./bots/BotFace";
import { BIG, MoveStrip, ToolRow } from "./BottomBar";
import { Captured } from "./Captured";
import { CoachBubble } from "./CoachBubble";
import { CoachFace, preloadFaces } from "./CoachFace";
import { AskForm, Conversation, UNSURE_NOTE } from "./Conversation";
import { classColor, MoveBadge } from "./MoveBadge";
import { END_BUTTON, EndButton } from "./EndButton";
import { EvalBar } from "./EvalBar";
import { SettingsButton, SettingsSheet } from "./GameSettings";
import { HoldButton } from "./HoldButton";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { MoveList } from "./MoveList";
import { Overlay } from "./Overlay";
import { TopBar } from "./Page";
import { PieceImage } from "./PieceImage";
import { Tool } from "./review/Stage";
import { SetupPanel } from "./SetupPanel";
import { useGameEnd } from "./useGameEnd";

const POINTS = { win: 1, draw: 0.5, loss: 0 } as const;
/** «3,5» */
const points = (sum: number) => String(sum).replace(".", ",");
const RESULT = { win: "Победа", draw: "Ничья", loss: "Поражение" } as const;

/** Облачко в партии на телефоне. Пока в него входит пять обычных строк, шрифт крупнее; над облачком стоит строка с именем. */
const SPEECH =
  "speech max-wide:h-(--fits) max-wide:shrink-0 max-wide:text-sm/[1.09rem] max-wide:[--above:1.25rem] max-wide:[--edge:0.375rem] coach-md:text-[0.9375rem]/[1.21875rem] coach-md:[--edge:0.5rem]";
/** Самый узкий телефон, партия с ботом закончена: итогу и словам бота нужны пять строк, поэтому имя уступает им место. */
const LAST_WORDS = "tiny:mt-auto tiny:text-sm/[1.05rem] tiny:[--above:0rem]";

/** Экран партии. against — с кем играем: у тренера и у бота партии разные. */
export function PlayScreen({ against = "coach" }: { against?: "coach" | "bot" }) {
  const game = (against === "bot" ? useBotGame : useGame)();
  const settings = useSettings();
  const bot = against === "bot" ? botOf(game.bot) : null;
  const name = bot?.name ?? settings.coachName;
  const [view, setView] = useState<number | null>(null);
  // Началась новая партия: просмотр прошлой закрыл бы её доску.
  const [viewed, setViewed] = useState(game.id);
  if (viewed !== game.id) {
    setViewed(game.id);
    setView(null);
  }
  const [chatting, setChatting] = useState(false);
  const closeChat = useCallback(() => setChatting(false), []);
  const [tuning, setTuning] = useState({ open: false, opener: "" });
  const tune = useCallback((opener: string) => setTuning({ open: true, opener }), []);
  const settingsSheet = <SettingsSheet bot={against === "bot"} open={tuning.open} opener={tuning.opener} onClose={() => setTuning((now) => ({ ...now, open: false }))} />;
  const { init, startFen, moves, phase, playerColor } = game;
  const { data: series } = useData<{ player: number; coach: number }>(`/api/games?score=1&except=${game.id}${game.bot ? `&bot=${game.bot}` : ""}`);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(ignoreEcho, []);

  // При переходе по меню встроенный скрипт в <head> не перезапускается: правило возвращающихся проверяем сами до отрисовки.
  useLayoutEffect(() => {
    if (STATIC) syncReturning();
  }, []);

  useEffect(() => {
    // Тренер мог не договорить: в партии с ботом голоса нет.
    if (against === "bot") return stopSpeaking();
    setAway(false);
    return () => {
      stopSpeaking();
      setAway(true);
    };
  }, [against]);

  const loading = game.phase === "loading";
  const setup = game.phase === "setup" || loading;
  useEffect(() => {
    // Лица нужны только в партии с тренером: на экране новой партии не качаем их впустую.
    if (setup || against === "bot") return;
    // Сначала доска и движок, потом лица; уход из партии отменяет загрузку.
    const stop = new AbortController();
    const timer = setTimeout(() => void preloadFaces(stop.signal), 1500);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [setup, against]);

  // Ответ на ошибку поставил мат или свёл партию вничью: ход можно вернуть, а продолжать нечего.
  const ended = useMemo(() => endOf({ phase, startFen, moves, playerColor }) !== null, [phase, startFen, moves, playerColor]);

  const over = game.phase === "over";
  const end = useGameEnd(game.id, over);
  // Партия кончилась, пока листали ходы: итог относится к последней позиции.
  const [wasOver, setWasOver] = useState(over);
  if (wasOver !== over) {
    setWasOver(over);
    setView(null);
  }
  // Партия, в которой нажали «Сдаться» и ещё не подтвердили.
  const [resigning, setResigning] = useState<string | null>(null);

  const last = game.moves.length - 1;
  // Просмотр прошлых ходов: null — показываем текущую позицию, -1 — начальную.
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const move = game.moves[index];
  const fens = useMemo(() => [startFen, ...moves.slice(0, index + 1).map(({ fen }) => fen)], [startFen, moves, index]);
  // Ходы заранее и ход, который ждёт подтверждения, уже видны на доске.
  const planned = live ? game.planned : [];
  const pending = canMove(game) && planned.length > 0;
  const fen = planned.length ? lookAhead(move?.fen ?? game.startFen, planned) : (move?.fen ?? game.startFen);
  const { seen } = end;
  useLayoutEffect(seen, [seen, fen]);
  const message = game.chat.find(({ id }) => id === game.shown) ?? null;
  const question = message?.answers && game.chat.find(({ id }) => id === message.answers);
  const lastMessage = game.chat.at(-1);
  const judged = game.moves.findLast((m) => m.by === "player");
  const waiting = (game.typing && !game.answering) || (game.answering && !(lastMessage?.from === "coach" && lastMessage.text));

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
  // Пока тренер думает, лицо не меняется: об этом говорят точки в облачке.
  const wanted = message?.mood ?? "calm";
  // Лицо в конце партии играет эмоцию один раз — в окне итога. На доске оно ждёт, а потом просто остаётся таким.
  const [mood, setMood] = useState(end.busy ? "calm" : wanted);
  if (mood !== wanted && !end.busy) setMood(wanted);

  if (setup) {
    // Бота выбирают на своём экране.
    if (against === "bot") return null;
    return (
      <div className="mx-auto max-w-[78rem] wide:grid wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(21rem,26rem)] wide:gap-5 wide:p-5">
        <h1 className="sr-only">Партия с тренером</h1>
        <TopBar>
          <p className="flex-1 animate-appear text-lg font-bold [--from-x:-1.25rem] [--from-y:0]">Мой тренер</p>
          <SettingsButton id="settings-top" onClick={tune} />
        </TopBar>
        <div className="hidden w-full max-w-[calc(var(--screen)-2.5rem)] place-self-center wide:block">
          <LazyBoard id="play" fen={game.startFen} orientation="w" movable={null} />
        </div>
        <section aria-label="Тренер" className="flex min-h-[calc(var(--screen)-var(--topbar))] flex-col px-4 wide:min-h-0 wide:gap-4 wide:rounded-xl wide:bg-panel wide:p-5">
          <div className="-my-1.5 hidden items-center justify-between wide:flex">
            <h2 className="text-lg font-bold">Новая партия</h2>
            <SettingsButton id="settings-side" className="-mr-2.5" onClick={tune} />
          </div>
          {STATIC ? (
            <>
              {/* В статике форма уже в HTML; что показать до ответа о сохранённой партии, решает атрибут на <html>. */}
              {loading && (
                <div data-typing="" className="max-wide:pt-3"><CoachBubble mood="calm" name={settings.coachName} typing /></div>
              )}
              <SetupPanel className={loading ? "setup-loading" : undefined} onStart={game.start} />
            </>
          ) : loading ? (
            <div className="max-wide:pt-3"><CoachBubble mood="calm" name={settings.coachName} typing /></div>
          ) : (
            <SetupPanel onStart={game.start} />
          )}
          {game.saveProblem && <p role="status" className="text-sm text-brass max-wide:order-first max-wide:pt-2">{game.saveProblem}</p>}
        </section>
        {settingsSheet}
      </div>
    );
  }

  const paused = live && game.phase === "mistake" && !pending;
  const onward = ended ? "Закончить" : "Играть дальше";
  const yourTurn = live && game.phase === "player" && !pending;
  // Пока тренер думает, можно ходить заранее.
  const ahead = live && settings.premove !== "off" && (game.phase === "judging" || game.phase === "coach");
  // Бот подсказывает в два шага: фигура, потом ход.
  const hintLabel = game.hintStep === 0 ? "Подсказка" : game.hintStep === 1 && !bot ? "Какая фигура?" : "Показать ход";
  const status = !live
    ? "Просмотр ходов"
    : pending
      ? "Подтверди ход"
      : game.phase === "player"
        ? "Твой ход"
        : game.phase === "mistake"
          ? canMove(game) ? "Твой выбор" : "Пауза"
          : over
            ? "Партия окончена"
            : bot
              ? `Ходит ${name}`
              : game.phase === "coach"
                ? "Ходит тренер"
                : "Смотрим ход";
  /** Соперник молчит: бот или тренер без звука. Состояние тогда видно рядом с именем, а не под доской. */
  const silent = bot !== null || !settings.voice;
  const outcome = over && game.outcome ? RESULT[game.outcome] : null;
  const farewell = bot !== null && outcome !== null;
  // На телефоне рядом с именем длинная надпись не поместится. Итог партии с ботом стоит в самом облачке.
  const shortStatus = !live
    ? "Просмотр"
    : over
      ? bot ? "" : (silent && outcome) || "Конец партии"
      : pending && (bot || game.style !== "normal")
        ? "Подтверди"
        : bot && !yourTurn ? "Думает" : status;
  /** Облачка нет: на его месте карточка соперника. */
  const quiet = !game.problem && !waiting && !message;
  // О последнем ходе тренер промолчал: скажет само состояние.
  const slip = paused && judged?.cls && CLASS_LABEL[judged.cls];
  const soundLabel = settings.voice ? "Выключить голос и сообщения" : "Включить голос и сообщения";
  const title = (
    <>
      <span className="truncate font-bold">{name}</span>
      {(over || bot || !settings.hideLevel) && <span className="text-base text-muted tabular-nums max-wide:text-sm">({bot?.rating ?? game.level})</span>}
      {!bot && game.style !== "normal" && (
        <span className="flex shrink-0 items-center gap-1 text-sm text-muted max-wide:-mx-1" title={`Характер: ${STYLE_WORDS[game.style].label.toLowerCase()}`}>
          <Icon name={game.style} className="size-3.5 tall:size-4 wide:size-4.5!" />
          <span className="max-wide:sr-only">{STYLE_WORDS[game.style].label}</span>
        </span>
      )}
    </>
  );

  /** Телефон: большие кнопки, когда нужно выбрать. Иначе null, и под доской стоят обычные три. */
  const choice = game.problem ? (
    <button type="button" className={`${BIG} btn-go`} onClick={game.recover}>Продолжить</button>
  ) : over ? (
    <Fragment key="over">
      <button type="button" className={BIG} onClick={game.leave}>Новая партия</button>
      <Link href={`/review?id=${game.id}`} className={`${BIG} btn-go`}>Разобрать партию</Link>
    </Fragment>
  ) : resigning === game.id ? (
    <Fragment key="resign">
      <button type="button" className={BIG} onClick={() => setResigning(null)}>Играть дальше</button>
      <button type="button" className={`${BIG} bg-alarm text-[#2a0a05]`} onClick={game.resign}>Сдаться</button>
    </Fragment>
  ) : pending ? (
    <Fragment key="confirm">
      <button type="button" className={BIG} onClick={game.forget}>Отменить</button>
      <button type="button" className={`${BIG} btn-go`} onClick={game.confirm}>Подтвердить</button>
    </Fragment>
  ) : null;

  return (
    <div
      className="mx-auto grid h-[max(var(--screen),34rem)] max-w-[84rem] grid-cols-1 wide:h-[var(--screen)] wide:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] wide:gap-6 wide:p-5"
    >
      <h1 className="sr-only">{bot ? `Партия с ботом ${name}` : "Партия с тренером"}</h1>

      <section aria-label="Доска" className="mx-auto flex min-h-0 w-full flex-col wide:max-w-[max(24rem,calc(var(--screen)-13rem))] wide:justify-center">
        <TopBar>
          <p className="min-w-0 flex-1 truncate text-lg font-bold">{game.opening ?? (bot ? "Партия с ботом" : "Мой тренер")}</p>
          {!bot && (
            <button
              type="button"
              id="chat-button"
              aria-label="Чат"
              title="Спросить тренера"
              aria-haspopup="dialog"
              aria-expanded={chatting}
              className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-ink"
              onClick={() => setChatting(true)}
            >
              <Icon name="chat" />
            </button>
          )}
          <SettingsButton id="settings-top" className="-ml-1" onClick={tune} />
        </TopBar>
        {/* На телефоне блоки делят свободное место поровну, на компьютере идут подряд. */}
        <div className="stage min-h-0 flex-1 wide:contents">
          {/* Высота постоянная: обычная реплика видна целиком, длинная прокручивается внутри облачка. */}
          <div className="stage-coach flex flex-col justify-end wide:h-32 wide:shrink-0">
            <div className="relative flex min-h-0 max-wide:flex-1 max-wide:px-4 wide:flex-1 wide:pt-1 wide:pb-1.5 tall:wide:pb-2.5">
              <div className={`flex min-w-0 flex-1 gap-3.5 rounded-xl wide:rounded-md ${quiet ? "bg-panel" : ""}`}>
                <Avatar
                  onOpen={end.reopen}
                  score={
                    <>
                      <span className="wide:hidden">{score ? `Ты ${score.player.toFixed(1)} : ${score.coach.toFixed(1)}` : "\u00a0"}</span>
                      <span className="hidden wide:inline">{score?.coach.toFixed(1) ?? "\u00a0"}</span>
                    </>
                  }
                  className={`max-wide:w-[clamp(4.5rem,100cqh-1.5rem,6rem)] max-wide:rounded-xl wide:w-[5.5rem] tall:wide:w-[4.5rem] ${quiet ? "" : "wide:self-end"}`}
                >
                  {bot ? (
                    <BotFace bot={bot} big className={`w-full max-wide:h-full ${quiet ? "h-full" : ""}`} />
                  ) : (
                    <CoachFace mood={mood} className={`w-full max-wide:h-full max-wide:bg-top max-wide:[&>canvas]:object-cover max-wide:[&>canvas]:object-top ${quiet ? "h-full bg-top [&>canvas]:object-cover [&>canvas]:object-top" : ""}`} />
                  )}
                </Avatar>
                {quiet ? (
                  // Место то же, что у облачка: доска не двигается.
                  <div className="flex min-w-0 flex-1 animate-appear flex-col justify-center py-1 pr-3 [--from-blur:4px] [--from-y:0] [animation-duration:220ms]">
                    <p className={`flex items-center gap-1.5 text-lg/6 tall:text-xl/7 tiny:text-base/6 ${bot ? "" : "pr-8"}`}>{title}</p>
                    <div aria-live="polite" data-testid="rival-status">
                      <p className={`tall:text-lg/6 ${yourTurn || pending || paused || outcome ? "font-semibold" : "text-muted"}`}>
                        {outcome ?? (!slip ? status : canMove(game) ? `${slip}. ${status}` : slip)}
                      </p>
                      {outcome && <p className="text-sm/4.5 text-muted tall:text-base/5">{game.reason}</p>}
                    </div>
                    {game.saveProblem && <p role="status" className={`${outcome ? "line-clamp-1" : "line-clamp-2"} text-[0.8125rem]/4 font-semibold text-brass wide:hidden`}>{game.saveProblem}</p>}
                  </div>
                ) : (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {/* На телефоне строке с именем достаётся то, что осталось от целых строк облачка. */}
                    <div className={`flex min-h-0 flex-1 items-center gap-1.5 wide:h-7 wide:flex-none ${bot ? "tiny:[&>.tabular-nums]:hidden" : "pr-7.5 wide:pr-9"} ${farewell ? "tiny:hidden" : ""}`}>
                      {title}
                      <p aria-live="polite" className={`ml-auto shrink-0 text-sm ${silent ? "" : "wide:hidden"} ${yourTurn || pending ? "font-semibold" : "text-muted"}`}>{shortStatus}</p>
                    </div>
                    {game.problem ? (
                      <div role="alert" className={`flex items-center gap-2 rounded-lg bg-alarm/25 px-3 py-2 text-[0.9375rem] leading-tight max-wide:overflow-y-auto max-wide:rounded-xl max-wide:py-[calc(var(--edge)/2)] ${SPEECH}`}>
                        <p className="flex-1 max-wide:my-auto">{game.problem}</p>
                        {/* На телефоне эта кнопка стоит под доской. */}
                        <button type="button" className="btn px-3 max-wide:hidden" onClick={game.recover}>Продолжить</button>
                      </div>
                    ) : (
                      <div className={`relative flex flex-col rounded-xl rounded-bl-none bg-paper text-paper-ink wide:mt-0.5 wide:min-h-0 wide:flex-1 wide:text-base/snug ${SPEECH} ${farewell ? LAST_WORDS : ""}`}>
                        <svg viewBox="0 0 12 14" className="absolute bottom-0 -left-[0.6875rem] w-3 text-paper" aria-hidden="true">
                          <path d="M12 14V0C10 7 6 12 0 14z" fill="currentColor" />
                        </svg>
                        {/* Короткая реплика стоит в облачке посередине. */}
                        <div aria-live="polite" data-testid="coach-bubble" className="scroll-cue min-h-0 flex-1 overflow-y-auto rounded-[inherit] px-3 wide:py-1.5 tall:wide:py-2 max-wide:flex max-wide:flex-col max-wide:*:my-auto max-wide:*:shrink-0">
                          {waiting ? (
                            <span className="flex h-5 items-center gap-1.5" role="status" aria-label={`${name} думает`}>
                              {[0, 1, 2].map((i) => (
                                <span key={i} className="typing-dot size-2 rounded-full bg-paper-ink" style={{ animationDelay: `${i * 0.18}s` }} />
                              ))}
                            </span>
                          ) : (
                            // Новая реплика проявляется, растущий ответ не мигает.
                            <div key={message?.id} className="animate-appear [--from-blur:4px] [--from-y:0.25rem] [animation-duration:220ms]">
                              {question && <p className="line-clamp-1 text-[0.875em] opacity-65 wide:mb-1 wide:text-sm">Ты: {question.text}</p>}
                              {/* Бот об итоге говорит шуткой, поэтому сам итог стоит отдельно. */}
                              {bot && outcome && <p data-testid="rival-status" className="font-bold">{outcome}. {game.reason}</p>}
                              <p>
                                {message?.cls && (
                                  <span className="mr-1 font-bold" style={{ color: `color-mix(in srgb, ${classColor(message.cls)} 72%, black)` }}>
                                    <span className="mr-1 inline-block align-[-0.2em]"><MoveBadge cls={message.cls} size={17} /></span>
                                    {CLASS_LABEL[message.cls]}.
                                  </span>
                                )}
                                {message?.text}
                              </p>
                              {message?.unsure && <p className="text-[0.875em] font-medium text-[#8a5a00] wide:mt-1 wide:text-sm">{UNSURE_NOTE}</p>}
                            </div>
                          )}
                        </div>
                        {/* На телефоне сбой сохранения виден в облачке: отдельная строка сдвинула бы доску. */}
                        {game.saveProblem && (
                          <p role="status" className="mx-3 -mt-1 mb-1 line-clamp-1 shrink-0 text-[0.8125rem] font-semibold text-[#8a5a00] tall:line-clamp-2 wide:hidden">{game.saveProblem}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {!bot && (
                // Кнопка одна на оба вида: после нажатия она остаётся под пальцем.
                <button
                  type="button"
                  className={`absolute -top-2.5 right-1.5 z-10 grid size-11 place-items-center rounded-lg text-muted transition-[color,translate] duration-220 ease-soft hover:text-ink wide:-top-0.5 wide:-right-1 wide:size-10 ${quiet ? "-translate-x-2 translate-y-2" : ""}`}
                  aria-label={soundLabel}
                  title={soundLabel}
                  onClick={() => {
                    unlockVoice();
                    void settings.change({ voice: !settings.voice });
                  }}
                >
                  <Icon name={settings.voice ? "sound" : "mute"} />
                </button>
              )}
            </div>
          </div>

          {/* На низком экране сначала сжимается тренер, и только потом доска. */}
          <div className="mx-auto flex w-full max-w-[max(18rem,min(27rem,calc(var(--screen)-15.75rem)),calc(var(--screen)-24rem))] tiny:max-w-[max(18rem,calc(var(--screen)-16.375rem))] flex-col wide:max-w-none wide:flex-row wide:gap-2">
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
                movable={yourTurn || ahead || (paused && !ended && canMove(game)) ? game.playerColor : null}
                premove={ahead ? { from: planFrom(game), onCancel: game.forget } : null}
                planned={planned.slice(pending ? 1 : 0).flatMap(({ from, to }) => [from, to])}
                onMove={(from, to, promotion) => {
                  setView(null);
                  // Сходил — значит, играет дальше.
                  setResigning(null);
                  return game.play(from, to, promotion);
                }}
                lastMove={pending ? planned[0] : move ? parseUci(move.uci) : null}
                arrows={live && !planned.length ? game.arrows.filter(({ kind }) => settings.arrows || kind === "hint") : []}
                hintSquare={live && !planned.length ? game.hintSquare : null}
                badge={settings.badges && !bot && badgeMove?.cls && !planned.length ? { square: badgeMove.uci.slice(2, 4), cls: badgeMove.cls } : null}
              />
            </div>
          </div>

          {/* Телефон: съеденные фигуры, лента ходов и три кнопки. Высота строк постоянная, доска не двигается. */}
          <Captured fens={fens} player={game.playerColor} from={bot ? "соперника" : "тренера"} className="flex px-4 wide:hidden [@media(height<44rem)]:hidden" />
          <MoveStrip
            moves={game.moves} startFen={game.startFen} current={index} onSelect={go}
            onBack={index < 0 ? null : () => go(index - 1)} onNext={live ? null : () => go(index + 1)} className="wide:hidden"
          />
          <ToolRow label="Кнопки партии" choice={choice} className="wide:hidden">
            {paused ? (
              <Tool big act="on" glyph={ended ? "last" : "show"} label={onward} onClick={game.playOn} />
            ) : (
              <Tool big act="resign" glyph="flag" label="Сдаться" onClick={() => setResigning(game.id)} />
            )}
            <Tool big glyph="hint" label={hintLabel} disabled={!paused && !yourTurn} onClick={() => void game.hint()} />
            {live ? (
              <Tool big act={paused ? "fix" : "undo"} glyph="undo" label="Отменить" go={paused} disabled={!judged || game.phase === "judging"} onClick={game.takeBack} />
            ) : (
              <Tool big act="last" glyph="last" label="К партии" go onClick={() => setView(null)} />
            )}
          </ToolRow>
        </div>

        {/* Компьютер: один ряд под доской. */}
        <div className="cascade cascade-row hidden h-20 shrink-0 items-center gap-2.5 wide:flex">
          {paused ? (
            <div className="grid flex-1 grid-cols-[1.35fr_1fr_1fr] gap-2">
              <button type="button" className="btn btn-go min-h-13 px-2" onClick={game.takeBack}>
                <Icon name="undo" /> Вернуть ход
              </button>
              <button type="button" className="btn px-2" onClick={() => void game.hint()}>Подсказка</button>
              <button type="button" className="btn px-2" onClick={game.playOn}>{onward}</button>
            </div>
          ) : (
            <>
              <Avatar score={score?.player.toFixed(1) ?? "\u00a0"} className="w-14">
                <span className="block bg-[#c9c8c2] p-1"><PieceImage piece={`${game.playerColor}P`} className="aspect-square w-full" /></span>
              </Avatar>
              <div className="min-w-0 flex-1 pl-0.5 leading-tight">
                <p className="font-bold">Ты</p>
                {silent ? (
                  <p className="text-sm text-muted">{game.playerColor === "w" ? "Белые" : "Чёрные"}</p>
                ) : (
                  <p className="truncate text-sm text-muted" aria-live="polite">{status}</p>
                )}
              </div>
              {!live ? (
                <button type="button" className="btn px-3" onClick={() => setView(null)}>К текущей позиции</button>
              ) : pending ? (
                <Fragment key="confirm">
                  <button type="button" className="btn min-h-13 px-5" onClick={game.forget}>Отменить</button>
                  <button type="button" className="btn btn-go min-h-13 px-8" onClick={game.confirm}>Подтвердить</button>
                </Fragment>
              ) : over ? (
                <Fragment key="over">
                  <button type="button" className="btn px-3" onClick={game.leave}>Новая партия</button>
                  <Link href={`/review?id=${game.id}`} className="btn btn-go px-2 text-center">Разобрать партию</Link>
                </Fragment>
              ) : (
                <>
                  <button type="button" className="btn px-3" disabled={game.phase !== "player"} onClick={() => void game.hint()}>
                    <Icon name="hint" />
                    {hintLabel}
                  </button>
                  <button type="button" className="btn px-3" title="Вернуть ход" disabled={!judged || game.phase === "judging"} onClick={game.takeBack}>
                    <Icon name="undo" />
                    Вернуть ход
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </section>

      {/* На компьютере ходы и разговор стоят рядом с доской. */}
      <aside aria-label={bot ? "Ходы" : "Ходы и разговор"} className="hidden min-h-0 flex-col gap-3 rounded-xl bg-panel p-4 wide:flex">
        <div className="-my-2 flex items-center">
          <h2 className="min-w-0 flex-1 truncate font-semibold">{game.opening ?? (game.startFen === DEFAULT_POSITION ? "Ходы" : "Игра с позиции")}</h2>
          <SettingsButton id="settings-side" className="-mr-2.5" onClick={tune} />
        </div>
        {/* Под доской эта строка сдвигала бы её. */}
        {game.saveProblem && <p role="status" className="text-sm text-brass">{game.saveProblem}</p>}
        <div className="min-h-0 flex-1">
          <MoveList moves={game.moves} startFen={game.startFen} current={index} badges={settings.badges && !bot && "player"} onSelect={go} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <HoldButton className="btn" disabled={index < 0} onClick={() => go(index - 1)}><Icon name="back" /> Назад</HoldButton>
          <HoldButton className="btn" disabled={live} onClick={() => go(index + 1)}>Вперёд <Icon name="next" /></HoldButton>
        </div>
        {/* Тренер без звука ещё ничего не сказал: место остаётся ходам. */}
        {!bot && (settings.voice || game.chat.length > 0) && (
          <div className="flex min-h-0 flex-1 flex-col border-t border-line pt-3">
            <Conversation chat={game.chat} name={name} />
          </div>
        )}
        {!bot && <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />}
        {!over && <Resign onResign={game.resign} />}
      </aside>

      <Overlay open={chatting} onClose={closeChat} label={`${name}, разговор`} id="chat" opener="chat-button">
        <div className="sheet absolute inset-x-0 bottom-0 flex max-h-[78%] min-h-[45%] flex-col gap-3 rounded-t-3xl bg-ground px-3 pt-3 pb-[max(0.75rem,var(--safe-bottom))] shadow-[0_6rem_0_var(--color-ground)]">
          <div className="flex items-center gap-3">
            <CoachFace mood={mood} className="size-12 rounded-lg" />
            <h2 className="flex-1 truncate text-lg font-bold">{name}</h2>
            <button type="button" className="grid size-11 place-items-center rounded-full text-muted" aria-label="Закрыть" onClick={closeChat}><Icon name="close" className="animate-turn" /></button>
          </div>
          <Conversation chat={game.chat} name={name} />
          <AskForm onAsk={ask} busy={game.answering} placeholder="Спроси: почему не конь f3?" />
        </div>
      </Overlay>
      {settingsSheet}
      {end.code && (
        <end.code.CoachEnd
          game={game}
          open={end.open}
          onClose={end.close}
          opener={END_BUTTON}
          name={name}
          // Имя тренера человек придумывает сам, и просклонять его нечем.
          against={bot?.against ?? "тренера"}
          instead={score ? `Счёт ${points(score.player)} : ${points(score.coach)}` : ""}
          href={`/review?id=${game.id}`}
          actions={
            <>
              <button type="button" className={BIG} onClick={() => { unlockVoice(); game.rematch(); }}>Реванш</button>
              <button type="button" className={BIG} onClick={game.leave}>Новая партия</button>
            </>
          }
        />
      )}
    </div>
  );
}

/**
 * Портрет со счётом всех партий внизу. На телефоне он во всю высоту блока: чем она меньше, тем меньше портрет, и лицо видно целиком.
 * onOpen — партия кончилась: нажатие на портрет снова открывает итог.
 */
function Avatar({ score, onOpen, className, children }: { score: ReactNode; onOpen?: (() => void) | null; className: string; children: ReactNode }) {
  return (
    <div className={`relative flex shrink-0 flex-col overflow-hidden rounded-md ${className}`}>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      <span
        className="block shrink-0 bg-[#55524e] text-center text-xs leading-4 font-bold whitespace-nowrap tabular-nums max-wide:text-[0.6875rem] max-wide:leading-5 coach-md:text-[0.8125rem] coach-md:leading-6"
        title="Счёт всех партий"
      >
        <span className="sr-only">Счёт: </span>
        {score}
      </span>
      {onOpen && (
        <>
          <span className="badge-pop absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-go text-go-ink tiny:size-5 wide:size-5.5" aria-hidden="true"><Icon name="star" className="size-4 tiny:size-3.5" /></span>
          <EndButton onClick={onOpen} className="inset-0 rounded-[inherit]" />
        </>
      )}
    </div>
  );
}

/** Компьютер: «Сдаться» с подтверждением. */
function Resign({ onResign }: { onResign: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn w-full" onClick={() => setAsking(true)}><Icon name="flag" /> Сдаться</button>;
  }
  return (
    <div className="rounded-lg bg-ground p-3">
      <p className="mb-2 font-semibold">Закончить партию и сдаться?</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn bg-alarm text-[#2a0a05]" onClick={onResign}>Сдаться</button>
        <button type="button" className="btn" onClick={() => setAsking(false)}>Отмена</button>
      </div>
    </div>
  );
}
