"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { accept, answer, decline, incoming, useLobby } from "@/lib/friends/lobby";
import type { Challenge, Person } from "@/lib/friends/protocol";
import { useTable } from "@/lib/friends/table";
import { terms } from "@/lib/friends/words";
import { Icon } from "../icons";
import { useMenu } from "../Menu";
import { useTopWindow } from "../Overlay";
import { preloadBoard } from "../preloadBoard";
import { PersonFace } from "./PersonFace";

/** Сколько плашка стоит, если на неё не ответили. Сам вызов при этом никуда не девается. */
const STAYS_MS = { challenge: 25_000, request: 12_000, note: 6000 };
/** Плашка могла появиться прямо под пальцем: первые мгновения она не нажимается. */
const DEAF_MS = 300;

/** Вызовы и приглашения поверх любой страницы. Страница и доска под ними не двигаются. */
export function Notices({ here }: { here: boolean }) {
  const router = useRouter();
  const top = useTopWindow((state) => state.node);
  const board = useTable((state) => state.game?.id);
  const lobby = useLobby();
  const { playing, starting, note, requests, fresh, friends } = lobby;
  const [hidden, setHidden] = useState<string[]>([]);
  const hide = useCallback((id: string) => setHidden((all) => [...all, id]), []);
  // Партия, доску которой уже видели: с неё человек ушёл сам.
  const [met, setMet] = useState("");
  if (here && playing && met !== playing.id) setMet(playing.id);

  // Список друзей на экране: всё, что ждёт ответа, и так перед глазами.
  const listed = here && !board && !top;
  // Партия с другом идёт по часам: отвлекать нельзя, вызов дождётся её конца.
  // В открытом меню о вызовах говорит число у «Друзей».
  const quiet = listed || playing !== null || top?.id === "menu";
  // Кто вызвал и ушёл, с тем партия всё равно не начнётся: плашка появится, когда он вернётся. О реванше спрашивает сам экран партии.
  const ready = ({ id, from, rematchOf }: Challenge) =>
    !hidden.includes(id) && friends.find((friend) => friend.id === from.id)?.online !== false && !(here && rematchOf && rematchOf === board);
  const challenge = quiet ? undefined : incoming(lobby).find(ready);
  const request = quiet || challenge ? undefined : requests.find(({ id }) => fresh.includes(id) && !hidden.includes(id));
  const away = playing && !here && met === playing.id && !hidden.includes(playing.id) ? playing : null;
  // Сайт сам ведёт к доске, но на медленной сети страница ещё загружается: нажатие «Принять» не должно пропасть без следа.
  const opening = here || away ? null : playing ? (met === playing.id ? null : playing.rival) : starting;

  useEffect(() => {
    if (listed && fresh.length) useLobby.setState({ fresh: [] });
  }, [listed, fresh]);
  // Примут — доска откроется без ожидания.
  const called = challenge !== undefined;
  useEffect(() => {
    if (called) void preloadBoard();
  }, [called]);

  const open = () => {
    useMenu.setState({ open: false });
    router.push("/friends");
  };

  return createPortal(
    <div className="pointer-events-none fixed inset-x-2 top-[calc(var(--safe-top)+0.5rem)] tiny:top-[calc(var(--safe-top)+0.25rem)] z-40 mx-auto flex max-w-md flex-col gap-2 *:pointer-events-auto wide:top-4 wide:right-4 wide:left-auto wide:w-96">
      {challenge && (
        <Plaque key={challenge.id} label="Вызов" person={challenge.from} loud stays={STAYS_MS.challenge} onHide={() => hide(challenge.id)}
          text={<>
            <span className="block truncate text-[1.0625rem] font-bold">{challenge.from.name} <span className="font-normal text-muted tabular-nums">({challenge.from.rating})</span></span>
            <span className="block text-sm/snug text-balance">{challenge.rematchOf ? "Реванш" : "Вызов"}: {terms(challenge)}</span>
          </>}
        >
          {(hit) => (
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button type="button" className="btn" onClick={hit(() => void decline(challenge))}>Отклонить</button>
              <button type="button" className="btn btn-go" onClick={hit(() => { void accept(challenge); open(); })}>Принять</button>
            </div>
          )}
        </Plaque>
      )}
      {request && (
        <Plaque key={request.id} label="Приглашение в друзья" person={request} stays={STAYS_MS.request} onHide={() => hide(request.id)}
          text={<><span className="block truncate font-bold">{request.name}</span><span className="block text-sm/snug text-muted">зовёт в друзья</span></>}
          side={(hit) => <button type="button" className="btn shrink-0 px-3 text-[0.9375rem]" onClick={hit(() => void answer(request, true))}>Принять</button>}
        />
      )}
      {opening && (
        <Plaque key="opening" label="Партия начинается" person={opening}
          text={<><span className="block truncate font-bold">{opening.name}</span><span className="block text-sm/snug text-muted">Открываем доску…</span></>}
        />
      )}
      {away && (
        <Plaque key={away.id} label="Идёт партия" person={away.rival} onHide={() => hide(away.id)}
          text={<><span className="block text-sm/snug text-muted">Идёт партия</span><span className="block truncate font-bold">{away.rival.name}</span></>}
          side={(hit) => <button type="button" className="btn btn-go shrink-0 px-3 text-[0.9375rem]" onClick={hit(open)}>К доске</button>}
        />
      )}
      {note && (
        <Plaque key={note.key} label="Сообщение" loud={note.bad} stays={STAYS_MS.note} onHide={() => useLobby.setState((now) => (now.note === note ? { note: null } : {}))}
          text={<span className="block py-1 text-[0.9375rem]/snug">{note.text}</span>}
        />
      )}
    </div>,
    top ?? document.body,
  );
}

type Hit = (action: () => void) => () => void;

function Plaque({ label, person, text, side, children, loud = false, stays, onHide }: {
  label: string;
  person?: Person;
  text: ReactNode;
  side?: (hit: Hit) => ReactNode;
  children?: (hit: Hit) => ReactNode;
  /** Диктор скажет сразу, не дожидаясь паузы. */
  loud?: boolean;
  /** Нет — стоит, пока не закроют. */
  stays?: number;
  /** Нет — плашка уйдёт сама, крестика у неё нет. */
  onHide?: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const shown = useRef(0);
  useEffect(() => { shown.current = performance.now(); }, []);
  const hit: Hit = (action) => () => {
    if (performance.now() - shown.current > DEAF_MS) action();
  };

  const last = useRef(onHide);
  useEffect(() => { last.current = onHide; });
  const leave = useCallback(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.current!.animate({ opacity: 0, translate: "0 -0.75rem" }, { duration: calm ? 0 : 180, easing: "ease-in", fill: "forwards" }).finished.then(() => last.current?.(), () => undefined);
  }, []);
  // Время идёт, только пока страница на виду: из другой вкладки плашку не заметить.
  useEffect(() => {
    if (!stays) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") timer = setTimeout(leave, stays);
    };
    arm();
    document.addEventListener("visibilitychange", arm);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", arm);
    };
  }, [stays, leave]);

  return (
    <section ref={root} aria-label={label} className="animate-appear rounded-2xl border border-line bg-panel p-2.5 pl-3 tiny:py-2 shadow-[0_0.75rem_2rem_rgb(0_0_0/0.5)] [--from-y:-0.75rem]">
      <div className="flex items-center gap-3">
        {person && <PersonFace person={person} className="size-11 shrink-0" />}
        <div role={loud ? "alert" : "status"} className="min-w-0 flex-1">{text}</div>
        {side?.(hit)}
        {onHide && (
          <button type="button" aria-label="Скрыть" className="-mr-1.5 -ml-1.5 grid size-11 shrink-0 place-items-center self-start rounded-lg text-muted hover:text-ink" onClick={leave}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {children?.(hit)}
    </section>
  );
}
