"use client";

import { DEFAULT_POSITION } from "chess.js";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { parseUci } from "@/lib/chess/notation";
import { other } from "@/lib/chess/pieces";
import { lookAhead } from "@/lib/chess/premove";
import { ignoreEcho } from "@/lib/echo";
import { useConnection } from "@/lib/friends/connection";
import { CLAIM_AFTER_MS, colorOf, timeLabel, type EndReason, type LiveGame } from "@/lib/friends/protocol";
import { fenOf, isMyTurn, movesBy, planFrom, useTable, type TableState } from "@/lib/friends/table";
import { useSettings } from "@/lib/game/settings";
import { BIG, MoveStrip, ToolRow } from "../BottomBar";
import { END_BUTTON, EndButton } from "../EndButton";
import { SettingsButton, SettingsSheet } from "../GameSettings";
import { Icon } from "../icons";
import { LazyBoard } from "../LazyBoard";
import { TopBar } from "../Page";
import { Tool } from "../review/Stage";
import { useArrowKeys } from "../review/useArrowKeys";
import { useGameEnd, type GameEndState } from "../useGameEnd";
import { Countdown } from "./Clock";
import { PlayerBar } from "./PlayerBar";
import { keepRival } from "./resume";
import { useAwake } from "./useAwake";

/** Обрыв короче этого виден только по часам: плашка мигала бы на каждой заминке сети. */
const OFFLINE_AFTER_MS = 1200;
/** Столько не нажимаются кнопки, которые сменились не от моего нажатия: палец мог уже идти к прежним. */
const SUDDEN_MS = 450;

/** Почему партия кончилась. Слова одни для победителя и проигравшего, если не сказано иначе: [победа, поражение]. */
const REASON: Record<EndReason, string | [string, string]> = {
  mate: "Мат",
  resign: ["Друг сдаёт партию", "Партия сдана"],
  time: ["У друга вышло время", "Время вышло"],
  left: ["Друга нет на связи", "Долго не было связи"],
  stalemate: "Пат: ходить нечем",
  repetition: "Позиция повторилась трижды",
  material: "Фигур для мата не хватает",
  fifty: "50 ходов без взятий",
  agreed: "По согласию",
  "time-material": "Время вышло, мат невозможен",
  aborted: "Первый ход не сделан",
};

/** Партия с другом. Всё берёт из useTable, а без партии ничего не показывает. */
export function FriendGame() {
  const table = useTable();
  const { game, me, rematch, settled } = table;
  const over = game?.over ?? null;
  // Отменённой партии как не было: итога у неё нет.
  const end = useGameEnd(game?.id ?? "", over !== null && over.reason !== "aborted");
  if (!game) return null;
  const color = colorOf(game, me);
  const [own, friend] = color === "w" ? [game.white, game.black] : [game.black, game.white];
  return (
    <>
      {/* Новая партия, например реванш, начинается с чистого экрана. А окно прежней закрывается уже над ней. */}
      <Game key={game.id} table={table} game={game} end={end} />
      {end.code && (
        <end.code.FriendEnd
          game={game}
          me={me}
          open={end.open}
          onClose={end.close}
          opener={END_BUTTON}
          name={friend.name}
          rating={over?.ratings?.[color]}
          // Новый рейтинг приходит вместе с ответом сервера.
          instead={game.rated ? `Рейтинг ${own.rating}` : "Без рейтинга"}
          invitation={table.note ?? invitationText(table, friend.name)}
          sudden={rematch?.by === "friend"}
          href={settled ? `/review?id=${game.id}` : null}
          actions={
            <RematchButtons table={table}>
              <button type="button" className={BIG} disabled={!settled} onClick={table.leave}>К друзьям</button>
            </RematchButtons>
          }
        />
      )}
    </>
  );
}

/** Что с реваншем. Отменённую партию никто не проиграл: реванш там ни при чём. */
function invitationText({ game, rematch }: TableState, name: string): string | null {
  if (!rematch) return null;
  const [call, answer, start] = game!.over?.reason === "aborted" ? ["сыграть снова", "Ждём ответа друга", "Начинаем партию"] : ["на реванш", "Ждём ответа на реванш", "Начинаем реванш"];
  return { friend: `${name} зовёт ${call}`, me: answer, both: start }[rematch.by];
}

function Game({ table, game, end }: { table: TableState; game: LiveGame; end: GameEndState }) {
  const { line, planned, clockAt, awayAt, rematch } = table;
  const premove = useSettings((state) => state.premove);
  const [view, setView] = useState<number | null>(null);
  const [resigning, setResigning] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [tuning, setTuning] = useState({ open: false, opener: "" });
  const tune = useCallback((opener: string) => setTuning({ open: true, opener }), []);
  useEffect(ignoreEcho, []);

  const color = colorOf(game, table.me);
  const rival = other(color);
  const people = { w: game.white, b: game.black };
  const { name } = people[rival];
  const { over } = game;
  useAwake(!over);
  const opponent = over ? null : people[rival];
  useEffect(() => keepRival(opponent), [opponent]);

  const last = line.length - 1;
  // Просмотр прошлых ходов: null — показываем текущую позицию, -1 — начальную.
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const go = useCallback((to: number) => setView(to >= last ? null : Math.max(-1, to)), [last]);
  useArrowKeys(useCallback((by) => go(index + by), [go, index]));

  const myTurn = isMyTurn(table);
  // Ход, который ждёт подтверждения. В чужую очередь те же ходы сделаны заранее.
  const pending = myTurn && planned.length > 0;
  const ahead = live && !over && !myTurn && premove !== "off";
  const shown = live ? planned : [];
  const here = fenOf(line.slice(0, index + 1));
  const fen = shown.length ? lookAhead(here, shown) : here;
  const { seen } = end;
  useLayoutEffect(seen, [seen, fen]);
  // Партия кончилась, пока листали ходы: итог относится к последней позиции.
  const [wasOver, setWasOver] = useState(over !== null);
  if (wasOver !== (over !== null)) {
    setWasOver(over !== null);
    setView(null);
  }
  const fens = useMemo(() => [DEFAULT_POSITION, ...line.slice(0, index + 1).map((step) => step.fen)], [line, index]);

  const offline = useOffline() && !over;
  const gone = over || offline ? null : game.away[rival];
  // Пока нет двух первых ходов, партия отменится сама.
  const claimAt = gone === null || game.firstMove !== null ? null : awayAt - gone + CLAIM_AFTER_MS;
  const claimable = usePassed(claimAt);
  const offered = !over && game.draw === rival;
  const offering = !over && game.draw === color;
  // Отказ видно, пока друг снова не сходит.
  const refused = table.refused !== null && line.length - table.refused < 2;
  // Одно предложение на свой ход: больше не принимает и сервер.
  const mayOffer = game.firstMove === null && table.offeredAt !== movesBy(game.moves, color);

  const [title, sub] = ((): [string, ReactNode] => {
    if (over) {
      const verdict = over.reason === "aborted" ? "Партия отменена" : over.winner === null ? "Ничья" : over.winner === color ? "Победа" : "Поражение";
      const reason = REASON[over.reason];
      return [verdict, invitationText(table, name) ?? (typeof reason === "string" ? reason : reason[over.winner === color ? 0 : 1])];
    }
    if (offline) return [myTurn || table.unsent ? "Нет связи, часы стоят" : "Нет связи", table.unsent ? "Ход отправится сам" : "Подключаюсь снова"];
    const turn = pending ? "Подтверди ход" : myTurn ? "Твой ход" : `Ходит ${name}`;
    if (offered) return ["Друг предлагает ничью", turn];
    if (claimable) return [turn, "Друг не на связи больше минуты"];
    if (gone !== null) {
      const since = <Countdown key="away" up from={gone} at={awayAt} />;
      return !myTurn && game.firstMove === null ? ["Друг не на связи", <>Часы стоят {since}</>] : [turn, <>Друг не на связи {since}</>];
    }
    if (game.firstMove !== null) {
      const rest = <Countdown key="first" from={game.firstMove} at={clockAt} />;
      return [turn, myTurn ? <>На первый ход осталось {rest}</> : <>Ждём первый ход {rest}</>];
    }
    if (offering) return [turn, "Ждём ответа о ничьей"];
    if (refused) return [turn, "Ничьей не будет, играем дальше"];
    if (!live) return [turn, "Смотришь прошлые ходы"];
    return [turn, `${timeLabel(game.time)}${game.rated ? ", на рейтинг" : ", без рейтинга"}`];
  })();

  const ratings = over?.ratings?.[color];
  const gain = ratings ? ratings.after - ratings.before : 0;

  /** Большие кнопки, когда нужно выбрать. Иначе null, и под доской стоят обычные три. */
  const choice = over ? (
    <Endgame table={table} aborted={over.reason === "aborted"} />
  ) : resigning ? (
    <Fragment key="resign">
      <button type="button" className={BIG} onClick={() => setResigning(false)}>Играть дальше</button>
      <button
        type="button"
        className={`${BIG} bg-alarm text-[#2a0a05]`}
        onClick={() => {
          setResigning(false);
          table.resign();
        }}
      >
        Сдаться
      </button>
    </Fragment>
  ) : pending ? (
    <Fragment key="confirm">
      <button type="button" className={BIG} onClick={table.forget}>Отменить</button>
      <button type="button" className={`${BIG} btn-go`} onClick={table.confirm}>Подтвердить</button>
    </Fragment>
  ) : offered ? (
    <Fragment key="offer">
      <button type="button" className={BIG} onClick={() => table.draw(false)}>Отклонить</button>
      <button type="button" className={`${BIG} btn-go`} onClick={() => table.draw(true)}>Принять ничью</button>
    </Fragment>
  ) : claimable ? (
    <button key="claim" type="button" className={`${BIG} btn-go`} onClick={table.claim}>Забрать победу</button>
  ) : null;

  // Эти кнопки приходят от друга или по часам, а не после моего нажатия.
  const ready = useSteady(over ? `over ${rematch?.by === "friend"}` : offered ? "offer" : claimable ? "claim" : null, SUDDEN_MS);

  const bar = (side: typeof color, className: string) => (
    <PlayerBar
      key={side}
      person={people[side]}
      rating={over?.ratings?.[side].after ?? people[side].rating}
      color={side}
      me={color}
      fens={fens}
      left={game.clocks[side]}
      at={clockAt}
      running={game.clocks.running === side}
      away={side === rival && gone !== null}
      className={className}
    />
  );
  const bottom = flipped ? rival : color;

  return (
    <div className="relative mx-auto flex h-[max(var(--screen),34rem)] flex-col [--bar:2.75rem] tall:[--bar:clamp(2.75rem,calc((var(--screen)-var(--safe-bottom)-41rem)/2),3.5rem)] wide:h-auto wide:min-h-(--screen) wide:max-w-[84rem] wide:justify-center wide:p-5">
      <h1 className="sr-only">Партия с другом: {name}</h1>
      <TopBar>
        {/* На низком экране на этом месте стоит состояние партии. */}
        <p className="min-w-0 flex-1 truncate text-lg font-bold not-tall:invisible">Партия с другом</p>
        {over ? <Leave table={table} /> : <SettingsButton id="settings-top" onClick={tune} />}
      </TopBar>

      {/* На телефоне блоки делят свободное место поровну. На компьютере слева доска, справа панель той же высоты. */}
      <div className="stage min-h-0 flex-1 wide:grid wide:flex-none wide:grid-cols-[minmax(0,calc(var(--screen)-2.5rem))_clamp(23rem,32%,25rem)] wide:grid-rows-[auto_auto_minmax(0,1fr)_auto_auto] wide:justify-center wide:gap-x-6">
        <div aria-hidden="true" className="hidden rounded-xl bg-panel wide:col-start-2 wide:row-span-5 wide:row-start-1 wide:block" />
        <div className="flex items-center gap-3 wide:col-start-2 wide:row-start-1 wide:h-20 wide:pr-3 wide:pl-5 not-tall:max-wide:absolute not-tall:max-wide:inset-x-13.5 not-tall:max-wide:top-0 not-tall:max-wide:h-(--topbar) tall:max-wide:mx-4 tall:max-wide:h-[clamp(2.75rem,calc(var(--screen)-var(--safe-bottom)-45.5rem),4rem)] tall:max-wide:rounded-xl tall:max-wide:bg-panel tall:max-wide:px-4">
          <div className="relative min-w-0 flex-1">
            <div aria-live="polite" data-testid="table-status">
              <div className="flex items-baseline gap-2">
                <p className={`min-w-0 flex-1 truncate text-lg/[1.4rem] font-bold not-tall:max-wide:text-base/[1.125rem] tiny:text-[0.9375rem]/[1.125rem]! wide:text-xl/tight ${offline ? "text-brass" : over?.winner === color ? "text-go" : !over && !myTurn && !offered ? "text-ink/80" : ""}`}>{title}</p>
                {ratings && (
                  <p data-testid="rating" className="shrink-0 animate-appear text-base/[1.4rem] font-bold whitespace-nowrap tabular-nums [--from-y:0] not-tall:max-wide:text-sm/[1.125rem] tiny:text-xs/[1.125rem]!">
                    <span className="sr-only">Рейтинг: </span>
                    {ratings.before} → {ratings.after} <span className={gain > 0 ? "text-go" : gain < 0 ? "text-alarm" : "text-muted"}>({gain > 0 ? "+" : gain < 0 ? "−" : ""}{Math.abs(gain)})</span>
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <p data-testid="table-note" className={`line-clamp-2 min-w-0 flex-1 text-[0.9375rem]/[1.15rem] not-tall:max-wide:text-[0.8125rem]/[0.9rem] wide:text-[0.9375rem]/snug ${table.note ? "text-brass" : over && rematch?.by === "friend" ? "font-semibold text-ink" : "text-muted"}`}>{table.note ?? sub}</p>
                {end.reopen && <Icon name="star" className="badge-pop -my-1 size-4.5 shrink-0 text-go not-tall:max-wide:size-4" />}
              </div>
            </div>
            {end.reopen && <EndButton onClick={end.reopen} className="inset-x-0 top-1/2 h-full min-h-11 -translate-y-1/2 rounded-lg" />}
          </div>
          <div className="hidden wide:block">{over ? <Leave table={table} /> : <SettingsButton id="settings-side" onClick={tune} />}</div>
        </div>

        {bar(other(bottom), "wide:col-start-2 wide:row-start-2")}
        {/* На низком экране доска чуть уже, чтобы хватило места кнопкам и часам. */}
        <div className="mx-auto w-full max-w-[max(18rem,calc(var(--screen)-15.5rem))] tiny:max-w-[max(18rem,calc(var(--screen)-17rem))] tall:max-w-[calc(var(--screen)-var(--safe-bottom)-11.5rem-2*var(--bar)-7*var(--gap))] wide:col-start-1 wide:row-span-5 wide:row-start-1 wide:max-w-none! wide:self-center">
          <LazyBoard
            id="play"
            fen={fen}
            orientation={bottom}
            movable={live && !over && (myTurn || ahead) && !pending ? color : null}
            premove={ahead ? { from: planFrom(table), onCancel: table.forget } : null}
            planned={shown.slice(pending ? 1 : 0).flatMap(({ from, to }) => [from, to])}
            onMove={(from, to, promotion) => {
              setView(null);
              // Сходил — значит, играет дальше.
              setResigning(false);
              return table.play(from, to, promotion);
            }}
            lastMove={pending && live ? planned[0] : index >= 0 ? parseUci(line[index].uci) : null}
          />
        </div>
        {bar(bottom, "wide:col-start-2 wide:row-start-4")}

        <MoveStrip
          moves={line} startFen={DEFAULT_POSITION} current={index} onSelect={go}
          onBack={index < 0 ? null : () => go(index - 1)} onNext={live ? null : () => go(index + 1)}
          // Длинный список прокручивается внутри: без contain он растянул бы панель и сдвинул доску.
          className="wide:col-start-2 wide:row-start-3 wide:min-h-36 wide:px-5 wide:py-3 wide:[contain:size]"
        />
        <ToolRow label="Кнопки партии" choice={choice} className={`wide:col-start-2 wide:row-start-5 wide:h-22 wide:px-5! wide:pt-3 wide:pb-5 ${ready ? "" : "pointer-events-none"}`}>
          <Tool big act="resign" glyph="flag" label="Сдаться" onClick={() => setResigning(true)} />
          {offering ? (
            <Tool big act="undraw" glyph="draw" label="Отозвать" spoken="Отозвать предложение ничьей" go onClick={() => table.draw(false)} />
          ) : (
            <Tool big act="draw" glyph="draw" label="Ничья" spoken="Предложить ничью" disabled={!mayOffer} onClick={() => table.draw(true)} />
          )}
          {live ? (
            <Tool big act="flip" glyph="flip" label="Перевернуть" spoken="Перевернуть доску" onClick={() => setFlipped(!flipped)} />
          ) : (
            <Tool big act="last" glyph="last" label="К партии" go onClick={() => setView(null)} />
          )}
        </ToolRow>
      </div>
      <SettingsSheet friend open={tuning.open} opener={tuning.opener} onClose={() => setTuning((now) => ({ ...now, open: false }))} />
    </div>
  );
}

/** Кнопки законченной партии под доской. */
function Endgame({ table, aborted }: { table: TableState; aborted: boolean }) {
  const { game, settled, leave } = table;
  return (
    <RematchButtons table={table} aborted={aborted}>
      {aborted ? (
        <button type="button" className={`${BIG} btn-go`} disabled={!settled} onClick={leave}>К друзьям</button>
      ) : settled ? (
        <Link href={`/review?id=${game!.id}`} className={`${BIG} btn-go wide:flex-[1.35]`}>Разобрать партию</Link>
      ) : (
        // Партия попадёт в «Партии», как только сервер подтвердит итог.
        <button type="button" className={`${BIG} btn-go wide:flex-[1.35]`} disabled>Разобрать партию</button>
      )}
    </RematchButtons>
  );
}

/** Реванш: позвать, передумать, ответить. Одинаково под доской и в окне итога. children — вторая кнопка: её место занимает ответ на приглашение. */
function RematchButtons({ table, aborted = false, children }: { table: TableState; aborted?: boolean; children: ReactNode }) {
  const { rematch, settled, again, noAgain } = table;
  if (rematch?.by === "both") return <button key="both" type="button" className={`${BIG} btn-go`} disabled>Начинаем…</button>;
  if (rematch?.by === "friend") {
    return (
      <Fragment key="invited">
        <button type="button" className={BIG} onClick={noAgain}>Отказаться</button>
        <button type="button" className={`${BIG} btn-go`} onClick={again}>Принять реванш</button>
      </Fragment>
    );
  }
  return (
    <Fragment key="over">
      {rematch ? (
        <button type="button" data-act="cancel" className={BIG} disabled={!rematch.id} onClick={noAgain}>Отменить</button>
      ) : (
        <button type="button" data-act="again" className={BIG} disabled={!settled} onClick={again}>{aborted ? "Сыграть снова" : "Реванш"}</button>
      )}
      {children}
    </Fragment>
  );
}

/** Законченную партию закрывает крестик на месте шестерёнки. */
function Leave({ table }: { table: TableState }) {
  return (
    <button
      type="button"
      aria-label="К друзьям"
      title="К друзьям"
      disabled={!table.settled}
      className="flex h-11 min-w-11 shrink-0 animate-appear items-center justify-center gap-1.5 rounded-lg font-semibold text-muted [--from-y:0] hover:text-ink"
      onClick={table.leave}
    >
      <span className="not-tall:hidden wide:hidden">К друзьям</span>
      <Icon name="close" />
    </button>
  );
}

/** Связи нет дольше обычной заминки. */
function useOffline(): boolean {
  const online = useConnection((state) => state.status === "online");
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (online) return;
    const timer = setTimeout(() => setLong(true), OFFLINE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [online]);
  return long && !online;
}

/** Держится ли значение уже столько мс. null — ждать нечего. */
function useSteady(value: string | null, ms: number): boolean {
  const [steady, setSteady] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSteady(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return value === null || steady === value;
}

/** Наступил ли этот миг по performance.now(). */
function usePassed(moment: number | null): boolean {
  const [passed, setPassed] = useState<number | null>(null);
  useEffect(() => {
    if (moment === null) return;
    const timer = setTimeout(() => setPassed(moment), Math.max(0, moment - performance.now()));
    return () => clearTimeout(timer);
  }, [moment]);
  return moment !== null && passed === moment;
}
