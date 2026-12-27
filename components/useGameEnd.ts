import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useTopWindow } from "./Overlay";

/** Последний ход едет 0,18 с, и ещё 0,9 с видна позиция, которой кончилась партия. */
const LOOK_MS = 1080;
/** Доска давно не менялась: сдача или время. Достаточно заметить, что партия кончилась. */
const QUICK_MS = 350;
/** Сначала загружается то, что нужно самой партии. */
const LOAD_AFTER_MS = 1500;

/** Окно вместе с отчётом, который в нём виден. Отдельный файл: первому экрану он не нужен. */
const loadCode = () => import("./EndWindow").then((code) => {
  useCode.setState({ code });
  return code;
});
const useCode = create<{ code: Awaited<ReturnType<typeof loadCode>> | null }>(() => ({ code: null }));

/** Партии, окно которых уже выходило: само оно выходит один раз. Помнит страница, а не браузер: после перезагрузки итог снова на виду. */
const met = new Set<string>();

export type GameEndState = {
  /** null — окно не загрузилось: остаются кнопки под доской. */
  code: Awaited<ReturnType<typeof loadCode>> | null;
  open: boolean;
  /** Окно сейчас выйдет или уже открыто: лицо тренера сыграет в нём, а не на доске. */
  busy: boolean;
  close: () => void;
  /** Открыть итог ещё раз. null — пока нечего: окно открыто, ещё выйдет само или не загрузилось. */
  reopen: (() => void) | null;
  /** Доска изменилась: отсюда считается, сколько видна последняя позиция. */
  seen: () => void;
};

/** Когда выходит окно итога. id — партия на доске, over — она кончилась. */
export function useGameEnd(id: string, over: boolean): GameEndState {
  const { code } = useCode();
  // Другое окно на экране: чат, настройки, меню. Итог ждёт, пока его закроют.
  const covered = useTopWindow(({ node }) => node !== null);
  const [opened, setOpened] = useState("");
  const [failed, setFailed] = useState("");
  // Партия, которая шла на глазах. Остальные кончились без нас: их итог показываем сразу.
  const [watched, setWatched] = useState("");
  if (id && !over && watched !== id) setWatched(id);
  // Началась новая партия, или сервер не принял сдачу: окна больше нет.
  if (!over && opened) setOpened("");
  const waiting = over && !met.has(id) && failed !== id;

  const router = useRouter();
  useEffect(() => {
    if (!id) return;
    const load = () => {
      loadCode().then(({ warm }) => warm(), () => over && setFailed(id));
      // Адрес тот же, что у кнопки отчёта: после нажатия он открывается сразу.
      router.prefetch(`/review?id=${id}`);
    };
    const timer = setTimeout(load, over ? 0 : LOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, [id, over, router]);

  const seenAt = useRef(0);
  const overAt = useRef(0);
  const seen = useCallback(() => { seenAt.current = performance.now(); }, []);
  // Эти отметки нужны таймеру, поэтому ставятся раньше него.
  useLayoutEffect(() => { if (!covered) seen(); }, [covered, seen]);
  useLayoutEffect(() => {
    if (over) overAt.current = performance.now();
    else met.delete(id);
  }, [id, over]);

  const show = useCallback(() => {
    met.add(id);
    setOpened(id);
  }, [id]);
  const ready = waiting && !covered && code !== null;
  const late = watched !== id;
  useEffect(() => {
    if (!ready) return;
    const at = late ? 0 : Math.max(overAt.current + QUICK_MS, seenAt.current + LOOK_MS);
    const timer = setTimeout(() => {
      code!.freshen();
      show();
    }, at - performance.now());
    return () => clearTimeout(timer);
  }, [ready, late, show, code]);

  const open = over && opened === id;
  const busy = waiting || open;
  return { code, open, busy, close: useCallback(() => setOpened(""), []), reopen: over && code && !busy ? show : null, seen };
}
