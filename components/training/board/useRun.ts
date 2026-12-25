import { useEffect, useRef, useState } from "react";
import type { Score } from "@/lib/training/board";
import { loadBoard } from "../../LazyBoard";

/** Сколько видно последнее решённое задание, а в «Прочитай ход» каждое. */
export const REST_MS = 450;
/** Второе касание того же места за это время — дрогнул палец, а не новый ответ. */
const ECHO_MS = 400;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Секунды подхода. Время стоит, пока вкладка скрыта и пока ученик ничего не может нажать. */
function useClock(running: boolean): () => number {
  const spent = useRef(0);
  const since = useRef<number | null>(null);
  useEffect(() => {
    if (!running) return;
    const stop = () => {
      if (since.current !== null) spent.current += performance.now() - since.current;
      since.current = null;
    };
    const turn = () => {
      stop();
      if (!document.hidden) since.current = performance.now();
    };
    turn();
    document.addEventListener("visibilitychange", turn);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", turn);
    };
  }, [running]);
  return () => Math.round((spent.current + (since.current === null ? 0 : performance.now() - since.current)) / 1000);
}

/** marks — какие задания решены без ошибок. */
export type Finish = (score: Score, marks: boolean[]) => void;

/** Подход: номер задания, ошибки и время. paused — тренер объясняет, время стоит. */
export function useRun(total: number, onFinish: Finish, paused = false) {
  const [at, setAt] = useState(0);
  const [marks, setMarks] = useState<boolean[]>([]);
  const [misses, setMisses] = useState(0);
  const [clean, setClean] = useState(true);
  // Доска загрузилась, и палец уже ушёл с кнопки, которая стояла на месте доски или кнопок под ней.
  const [ready, setReady] = useState(false);
  const pressed = useRef({ square: "", time: 0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Задание решено, но ещё на экране. */
  const resting = marks.length > at;
  const last = at === total - 1;
  const seconds = useClock(ready && !resting && !paused);

  useEffect(() => {
    if (ready) return;
    let active = true;
    Promise.all([loadBoard(), wait(ECHO_MS)]).then(() => active && setReady(true), () => undefined);
    return () => {
      active = false;
    };
  }, [ready]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    at,
    last,
    marks,
    resting,
    /** Нажатия сейчас ничего не значат. */
    busy: !ready || resting,
    /** Ещё нечего начинать сначала. */
    fresh: !marks.length && !misses,
    isEcho(square: string): boolean {
      const time = performance.now();
      const echo = pressed.current.square === square && time - pressed.current.time < ECHO_MS;
      pressed.current = { square, time };
      return echo;
    },
    miss() {
      setMisses(misses + 1);
      setClean(false);
    },
    /** Задание решено. rest — сколько оно ещё стоит на экране. */
    pass(rest = last ? REST_MS : 0) {
      const score = { misses, seconds: seconds() };
      const done = [...marks, clean];
      const next = () => (last ? onFinish(score, done) : setAt(at + 1));
      setMarks(done);
      setClean(true);
      if (rest) timer.current = setTimeout(next, rest);
      else next();
    },
    /** Под пальцем сменились кнопки: повторное касание не должно нажать новую. */
    hold: () => setReady(false),
  };
}

export type Run = ReturnType<typeof useRun>;
