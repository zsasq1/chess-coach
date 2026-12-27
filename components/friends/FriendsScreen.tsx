"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useConnection } from "@/lib/friends/connection";
import { goLive } from "@/lib/friends/live";
import { accept, add, answer, decline, incoming, remove, useLobby } from "@/lib/friends/lobby";
import { nameProblem, type Friend, type Me, type Person } from "@/lib/friends/protocol";
import { useTable } from "@/lib/friends/table";
import { agreedText, callText, presence, scoreText, terms } from "@/lib/friends/words";
import { Fold } from "../Fold";
import { Icon } from "../icons";
import { Loading, PageBody } from "../Page";
import { preloadBoard } from "../preloadBoard";
import { CallCard } from "./CallCard";
import { ChallengeSheet, Dots, Duel } from "./ChallengeSheet";
import { FriendGame } from "./FriendGame";
import { MeSheet } from "./MeSheet";
import { Ask, NickForm } from "./NickForm";
import { PersonFace } from "./PersonFace";
import { keptRival } from "./resume";

const never = () => () => undefined;
/** Страница собрана заранее и ничего не знает о нике: до запуска в браузере список показывать рано. */
const useStarted = () => useSyncExternalStore(never, () => true, () => false);

/** Раздел «Друзья»: партия, если она на доске, иначе список друзей. */
export function FriendsScreen() {
  const started = useStarted();
  const game = useTable((state) => state.game !== null);
  const { me, starting } = useLobby();
  const connecting = useConnection(({ status }) => status === "off" || status === "connecting");
  const [kept] = useState(keptRival);
  useEffect(goLive, []);
  // Вызов могут принять в любой миг: доска должна быть уже загружена.
  useEffect(() => void preloadBoard(), []);

  if (!started) return <PageBody title="Друзья"><Loading /></PageBody>;
  if (game) return <FriendGame />;
  if (!me) return <PageBody title="Друзья"><NickForm /></PageBody>;
  if (starting) return <PageBody title="Друзья"><Starting me={me} rival={starting} text="Начинаем партию" /></PageBody>;
  if (kept && connecting) return <PageBody title="Друзья"><Starting me={me} rival={kept} text="Возвращаемся к партии" /></PageBody>;
  return <Friends me={me} />;
}

/** Мгновение, пока сервер не прислал доску: после «Принять» или после перезагрузки посреди партии. */
const Starting = ({ me, rival, text }: { me: Me; rival: Person; text: string }) => (
  <div className="grid min-h-[60dvh] animate-appear content-center text-center">
    <Duel left={me} right={rival} />
    <p role="status" className="mt-6 text-2xl/tight font-extrabold">{text}<Dots /></p>
  </div>
);

/** «5 минут назад» само становится «6 минут назад». */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Сначала те, с кем можно сыграть сейчас, потом те, кто заходил недавно. */
const byPresence = (a: Friend, b: Friend) => Number(b.online) - Number(a.online) || Number(a.playing) - Number(b.playing) || (a.online ? a.name.localeCompare(b.name) : b.seen - a.seen);

/** Вызов пришёл на уже открытую страницу: то, что стоит под ним, съезжает, а не прыгает. */
function useMakeWay(page: RefObject<HTMLDivElement | null>) {
  const seen = useRef<HTMLElement[] | null>(null);
  useLayoutEffect(() => {
    const before = seen.current;
    const asks = page.current?.querySelector<HTMLElement>(".asks");
    const cards = [...(asks?.children ?? [])] as HTMLElement[];
    seen.current = page.current && cards;
    const fresh = cards.filter((card) => card.matches("[data-call]") && !before?.includes(card));
    // Прокрученную страницу держит на месте сам браузер: см. useUnseen.
    if (!before || !asks || !fresh.length || page.current!.style.overflowAnchor === "auto" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rest = ([...page.current!.children, ...cards] as HTMLElement[]).filter((node) => node !== asks && !fresh.includes(node));
    const places = () => rest.map((node) => [node.offsetLeft, node.offsetTop]);
    const now = places();
    // Где всё стояло бы без новых карточек. Прежние места не помним: с тех пор экран могли повернуть.
    const added = fresh.length === cards.length ? [asks] : fresh;
    added.forEach((node) => { node.hidden = true; });
    const old = places();
    added.forEach((node) => { node.hidden = false; });
    rest.forEach((node, i) => {
      const [x, y] = [old[i][0] - now[i][0], old[i][1] - now[i][1]];
      if (x || y) node.animate({ transform: [`translate(${x}px, ${y}px)`, "none"] }, { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    });
  });
}

/** Верх экрана закрывает шапка. На компьютере она уезжает вместе со страницей. */
const lid = () => Math.max(0, document.querySelector("header")!.getBoundingClientRect().bottom);
/** Не меньше высоты карточки вызова. */
const CARD_PX = 200;

/**
 * Открыт полный список или страница прокручена, и карточки на экране нет: тогда о ней скажет плашка, Notices.tsx.
 * Что здесь уже видели, о том второй раз не говорим. ids — в том же порядке, что и карточки.
 */
function useUnseen(page: RefObject<HTMLDivElement | null>, ids: string[]) {
  const seen = useRef(new Set<string>());
  useLayoutEffect(() => {
    const look = () => {
      const cards = page.current?.querySelector(".asks")?.children;
      const unseen = ids.filter((id, i) => {
        if (seen.current.has(id)) return false;
        const { top, bottom } = cards?.[i]?.getBoundingClientRect() ?? { top: 0, bottom: 0 };
        const middle = (top + bottom) / 2;
        if (middle <= lid() || middle >= innerHeight) return true;
        seen.current.add(id);
        return false;
      });
      if (unseen.join() !== useLobby.getState().unseen.join()) useLobby.setState({ unseen });
    };
    const scroll = () => {
      look();
      // Когда над экраном что-то добавилось, браузер сам удерживает то, что человек читает. У верха страницы это мешает:
      // новый вызов ушёл бы за край. Решать надо заранее, когда вызов уже на странице, поздно.
      page.current?.style.setProperty("overflow-anchor", page.current.getBoundingClientRect().top + CARD_PX > lid() ? "none" : "auto");
    };
    // Каскад только что показан, а страница может быть уже прокручена.
    if (page.current && !page.current.style.overflowAnchor) scroll();
    else look();
    addEventListener("scroll", scroll, { passive: true });
    return () => removeEventListener("scroll", scroll);
  });
  useEffect(() => () => useLobby.setState({ unseen: [] }), []);
}

function Friends({ me }: { me: Me }) {
  const lobby = useLobby();
  const { requests, sent, calls, playing } = lobby;
  const friends = lobby.friends.toSorted(byPresence);
  const invites = incoming(lobby);
  const now = useNow();
  const page = useRef<HTMLDivElement>(null);
  useMakeWay(page);
  useUnseen(page, [...invites, ...requests].map(({ id }) => id));
  const [all, setAll] = useState(false);
  const [profile, setProfile] = useState(false);
  const [asking, setAsking] = useState({ id: "", open: false, opener: "" });
  const ask = useCallback((id: string, opener: string) => setAsking({ id, open: true, opener }), []);
  const rival = friends.find(({ id }) => id === asking.id);
  // Партия началась: окно вызова своё дело сделало.
  if (playing && asking.open) setAsking({ ...asking, open: false });

  const sheets = (
    <>
      {rival && (
        <ChallengeSheet rival={rival} friends={friends} now={now} open={asking.open} opener={asking.opener}
          onClose={() => setAsking((state) => ({ ...state, open: false }))} onRival={(id) => setAsking((state) => ({ ...state, id }))} />
      )}
      <MeSheet me={me} open={profile} onClose={() => setProfile(false)} opener="my-nick" />
    </>
  );

  if (all && friends.length > 0) {
    return (
      <PageBody title={`Друзья: ${friends.length}`} back={{ label: "Назад", onClick: () => setAll(false) }} aside={<Offline />}>
        <ul className="cascade max-w-3xl divide-y divide-line/60">
          {friends.map((friend) => <Row key={friend.id} friend={friend} now={now} called={calls[friend.id]?.state === "waiting"} onAsk={ask} />)}
        </ul>
        {sheets}
      </PageBody>
    );
  }

  return (
    <PageBody title="Друзья" aside={<Offline />}>
      <div ref={page} className="cascade flex flex-col gap-6 wide:grid wide:grid-cols-[minmax(0,1fr)_22rem] wide:items-start wide:gap-x-10">
        {(invites.length > 0 || requests.length > 0) && (
          <section aria-label="Ждут твоего ответа" className="asks relative z-1 grid gap-y-2.5 wide:col-span-2 wide:grid-cols-subgrid">
            {invites.map((invite, i) => (
              <Asks key={invite.id} person={invite.from} title={callText(invite)} about={terms(invite)} away={friends.find(({ id }) => id === invite.from.id)?.online === false} agreed={invite.accepted} onNo={() => void decline(invite)} onYes={() => void accept(invite)} order={i} />
            ))}
            {requests.map((person) => (
              <Asks key={person.id} person={person} title={`${person.name} зовёт в друзья`} about={`Рейтинг ${person.rating}`} onNo={() => void answer(person, false)} onYes={() => void answer(person, true)} />
            ))}
          </section>
        )}

        <div className="flex flex-col gap-6 wide:order-last">
          <button type="button" id="my-nick" aria-haspopup="dialog" className="flex w-full items-center gap-3 rounded-2xl bg-panel p-3 pr-4 text-left hover:brightness-115" onClick={() => setProfile(true)}>
            <PersonFace person={me} className="size-12 shrink-0" />
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block truncate text-lg font-bold">{me.name}</span>
              <span className="block text-sm text-muted">Твой рейтинг <b className="text-ink tabular-nums">{me.rating}</b></span>
            </span>
            <Icon name="next" className="shrink-0 text-muted" />
          </button>
          <div className="max-wide:hidden"><Invite sent={sent} /></div>
        </div>

        {friends.length > 0 ? (
          <section aria-labelledby="friends-title" className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 id="friends-title" className="text-xl font-extrabold">Друзья</h2>
              <span className="grid h-6 min-w-6 place-items-center rounded-full bg-raised px-1.5 text-sm font-bold text-ink/80 tabular-nums">{friends.length}</span>
              <button type="button" className="-my-2 -mr-2 ml-auto min-h-11 px-2 font-semibold text-muted hover:text-ink" onClick={() => setAll(true)}>Посмотреть всё</button>
            </div>
            {/* Лента идёт до самых краёв экрана: видно, что её можно листать. Один или два друга занимают всю ширину.
                Без «прилипания»: оно держало бы прежнюю карточку, и друг, который зашёл и встал первым, оказался бы за левым краем. */}
            <ul className="-mx-4 mt-3 flex gap-3 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none] wide:mx-0 wide:grid wide:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] wide:px-0">
              {friends.map((friend) => <Card key={friend.id} friend={friend} now={now} called={calls[friend.id]?.state === "waiting"} onAsk={ask} />)}
            </ul>
          </section>
        ) : (
          <Nobody me={me} />
        )}

        <div className="wide:hidden"><Invite sent={sent} /></div>
      </div>
      {sheets}
    </PageBody>
  );
}

/** Строка в шапке: место под неё есть всегда, и страница не сдвигается. Короткий обрыв не показываем. */
function Offline() {
  const { status, problem } = useConnection();
  if (problem) return <span role="alert" className="text-brass">{problem}</span>;
  if (status !== "lost") return null;
  return <span role="status" className="animate-appear text-muted [--from-y:0] [--i:45]">Нет связи, пробую снова</span>;
}

/** Кнопка вызова. Пока вызов без ответа, она открывает то же окно с ожиданием. */
function AskButton({ friend, called, onAsk, id, className = "" }: { friend: Friend; called: boolean; onAsk: (id: string, opener: string) => void; id: string; className?: string }) {
  return (
    <button
      type="button"
      id={id}
      aria-haspopup="dialog"
      aria-label={`${called ? "Ждём ответа" : "Вызвать"}: ${friend.name}`}
      className={`btn ${friend.online && !friend.playing && !called ? "btn-go" : ""} ${className}`}
      onClick={() => onAsk(friend.id, id)}
    >
      {called ? <>Ждём<Dots /></> : "Вызвать"}
    </button>
  );
}

const Presence = ({ friend, now }: { friend: Friend; now: number }) => (
  <span className={friend.playing ? "text-brass" : friend.online ? "text-go" : "text-muted"}>{presence(friend, now)}</span>
);

function Card({ friend, now, called, onAsk }: { friend: Friend; now: number; called: boolean; onAsk: (id: string, opener: string) => void }) {
  return (
    <li aria-label={friend.name} className="flex min-w-0 shrink-0 grow basis-40 flex-col rounded-2xl bg-panel p-2.5 pt-3 text-center">
      <PersonFace person={friend} className="mx-auto mt-1 w-18 rounded-xl!" />
      <span className="mt-2.5 truncate text-[1.0625rem]/snug font-bold">{friend.name}</span>
      <span className="text-sm/snug text-muted tabular-nums">{friend.rating}</span>
      <span className="truncate text-[0.8125rem]/[1.2rem]"><Presence friend={friend} now={now} /></span>
      <AskButton id={`ask-${friend.id}`} friend={friend} called={called} onAsk={onAsk} className="mt-3 w-full" />
    </li>
  );
}

/** Строка полного списка: ещё и счёт партий, а под «троеточием» — «Убрать из друзей». */
function Row({ friend, now, called, onAsk }: { friend: Friend; now: number; called: boolean; onAsk: (id: string, opener: string) => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const fold = `more-${friend.id}`;
  return (
    <li aria-label={friend.name}>
      {/* На самом узком экране кнопка встаёт отдельной строкой: иначе от ников остались бы три буквы. */}
      <div className="flex items-center gap-3 py-3 tiny:flex-wrap">
        <PersonFace person={friend} className="size-14 shrink-0 max-[24rem]:size-11" />
        <div className="min-w-0 flex-1 text-sm/snug">
          <p className="flex flex-wrap gap-x-1.5 text-base/snug"><b className="max-w-full truncate">{friend.name}</b> <span className="text-muted tabular-nums">{friend.rating}</span></p>
          <p className="truncate"><Presence friend={friend} now={now} /></p>
          <p className="text-muted">{scoreText(friend.score)}</p>
        </div>
        <AskButton id={`row-${friend.id}`} friend={friend} called={called} onAsk={onAsk} className="shrink-0 px-3! tiny:order-last tiny:w-full" />
        <button type="button" aria-label={`Ещё: ${friend.name}`} aria-expanded={open} aria-controls={fold} className="-mr-2 -ml-2 grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-ink"
          onClick={() => { setOpen(!open); setSure(false); }}>
          <Icon name="more" strokeWidth={3.2} />
        </button>
      </div>
      <Fold id={fold} open={open}>
        <div className="flex min-h-14 items-center justify-end gap-2 pb-3">
          {sure ? (
            <>
              <p className="flex-1 text-[0.9375rem]/snug">Точно убрать {friend.name}?</p>
              <button type="button" className="btn px-3!" onClick={() => void remove(friend)}>Убрать</button>
              <button type="button" className="btn px-3!" onClick={() => setOpen(false)}>Оставить</button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setSure(true)}>Убрать из друзей</button>
          )}
        </div>
      </Fold>
    </li>
  );
}

/** Кто-то ждёт ответа: зовёт сыграть или дружить. */
function Asks({ person, title, about, away = false, agreed = false, onNo, onYes, order }: {
  person: Person;
  title: string;
  about: string;
  /** Партия начнётся, только когда на сайте оба. */
  away?: boolean;
  /** Вызов уже принят, и ждём вызвавшего. */
  agreed?: boolean;
  onNo: () => void;
  onYes: () => void;
  /** Зовёт сыграть: какой это вызов по счёту. Нет — зовёт дружить. */
  order?: number;
}) {
  const look = "rounded-2xl bg-panel p-3";
  const inside = (
    <>
      <div className="flex items-center gap-3">
        <PersonFace person={person} className="size-12 shrink-0" />
        <div className="min-w-0 leading-snug">
          <p className="font-bold wrap-anywhere">{title}</p>
          <p className="text-sm/snug text-muted">{about}</p>
          {agreed ? <p role="status" className="text-sm/snug text-go text-balance">{agreedText(person.name)}</p> : away && <p className="text-sm/snug text-brass">Сейчас не в сети</p>}
        </div>
      </div>
      {agreed ? (
        <button type="button" className="btn mt-3 w-full" onClick={onNo}>Передумать</button>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn" onClick={onNo}>Отклонить</button>
          <button type="button" className="btn btn-go" onClick={onYes}>Принять</button>
        </div>
      )}
    </>
  );
  return order === undefined
    ? <div role="group" aria-label={title} className={look}>{inside}</div>
    : <CallCard role="group" aria-label={title} live={!agreed} order={order} className={look}>{inside}</CallCard>;
}

/** Поле «Добавить друга» и приглашения без ответа. */
function Invite({ sent }: { sent: Person[] }) {
  return (
    <section aria-label="Добавить друга">
      <Ask row label={<span className="text-xl font-extrabold">Добавить друга</span>} button="Позвать" hint="Введи ник друга точно, как он пишется" send={add}
        field={{ maxLength: 17, autoComplete: "off", autoCapitalize: "off", placeholder: "Ник друга", "aria-label": "Ник друга", enterKeyHint: "send" }} check={(name) => (name ? nameProblem(name) : "Введи ник друга")} />
      {sent.length > 0 && (
        <ul aria-label="Отправленные приглашения" className="mt-2 divide-y divide-line/60">
          {sent.map((person) => (
            <li key={person.name} className="flex animate-appear items-center gap-3 py-2">
              <PersonFace person={person} className="size-10 shrink-0" />
              <div className="min-w-0 flex-1 text-sm/snug">
                <p className="truncate text-base/snug font-semibold">{person.name}</p>
                <p className="text-muted">Приглашение отправлено</p>
              </div>
              <button type="button" className="btn px-3!" aria-label={`Отозвать приглашение: ${person.name}`} onClick={() => void remove(person)}>Отозвать</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Первый вход: друзей ещё нет. */
const Nobody = ({ me }: { me: Me }): ReactNode => (
  <section aria-label="Друзей пока нет" className="rounded-2xl bg-panel px-5 py-6 text-center wide:py-14">
    <h2 className="text-2xl font-extrabold">Позови первого друга</h2>
    <p className="mt-3 text-muted">Скажи другу свой ник:</p>
    <p className="mx-auto mt-1 w-fit max-w-full text-3xl font-extrabold wrap-anywhere text-go select-all">{me.name}</p>
    <p className="mt-3 text-muted">Пусть откроет этот сайт, выберет «Друзья» и позовёт тебя. Или введи его ник <span className="wide:hidden">ниже</span><span className="max-wide:hidden">справа</span>.</p>
  </section>
);
