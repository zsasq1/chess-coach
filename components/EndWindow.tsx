import { useEffect, useState } from "react";
import { END_EMOTIONS } from "@/lib/coach/emotions";
import { toSaved } from "@/lib/friends/archive";
import type { LiveGame } from "@/lib/friends/protocol";
import { preloadFinish, useFinish } from "@/lib/game/finish";
import { recordOf, type GameState } from "@/lib/game/store";
import type { SavedGame } from "@/lib/game/types";
import { forgetPlayed, preloadFaces } from "./CoachFace";
import { GameEnd, type GameEndProps } from "./GameEnd";
import { keepImages } from "./keepImages";
import { RivalFace } from "./RivalFace";

/** Чуть дольше, чем закрывается Overlay. */
const GONE_MS = 300;
/** Столько окно не слышит нажатий, если вышло или сменило кнопки само: палец мог уже идти к доске или к прежней кнопке. */
const DEAF_MS = 450;

/** Партия идёт: заранее загружает всё, что понадобится в её конце. */
export function warm(): void {
  preloadFinish();
  // С ботом и с другом тренера на экране не было.
  keepImages(["/coach/calm.webp"]);
  void preloadFaces(undefined, END_EMOTIONS);
}

/** Окно этой партии выходит впервые. В партии с ботом и с другом лица тренера не было, и в памяти ещё эмоция прошлого итога. */
export const freshen = forgetPlayed;

type Props = Omit<GameEndProps, "game" | "finish" | "rival"> & {
  name: string;
  /** Имя после слова «против», если оно склоняется. */
  against?: string;
  /** Кнопки сменились не от моего нажатия. */
  sudden?: boolean;
};

/** Конец партии с тренером или с ботом. */
export function CoachEnd({ game, ...props }: Props & { game: GameState }) {
  const over = game.phase === "over";
  const [saved, setSaved] = useState<SavedGame | null>(null);
  // Собираем один раз: разговор после партии отчёта не меняет, а название дебюта может прийти позже.
  if (over && (saved?.id !== game.id || saved.moves !== game.moves || saved.opening !== game.opening)) setSaved(recordOf(game));
  return <Window saved={saved} over={over} {...props} />;
}

/** Конец партии с другом. */
export function FriendEnd({ game, me, ...props }: Props & { game: LiveGame; me: string }) {
  const over = game.over && game.over.reason !== "aborted" ? game.over : null;
  // Сначала итог виден по своим данным, а потом его подтверждает сервер: партия от этого не меняется.
  const key = over && [game.id, game.moves.length, over.reason, over.winner].join();
  const [{ saved, at }, setSaved] = useState<{ saved: SavedGame | null; at: string }>({ saved: null, at: "" });
  if (key && key !== at) setSaved({ saved: toSaved(game, me), at: key });
  return <Window saved={saved} over={over !== null} {...props} />;
}

function Window({ saved, over, name, against, sudden = false, ...props }: Props & { saved: SavedGame | null; over: boolean }) {
  // Началась новая партия: окно закрывается ещё с прежней, а потом она больше не нужна.
  const [gone, setGone] = useState(!over);
  if (over && gone) setGone(false);
  useEffect(() => {
    if (over) return;
    const timer = setTimeout(() => setGone(true), GONE_MS);
    return () => clearTimeout(timer);
  }, [over]);

  const game = gone ? null : saved;
  const finish = useFinish(game);
  useDeaf(props.open, sudden);
  return game && finish && <GameEnd {...props} game={game} finish={finish} rival={{ name, against, face: <RivalFace game={game} /> }} />;
}

/** Не пускает в окно нажатия, которые начались раньше, чем человек его увидел. Клавиатура работает сразу. */
function useDeaf(open: boolean, sudden: boolean): void {
  useEffect(() => {
    if (!open) return;
    const until = performance.now() + DEAF_MS;
    let down: number | null = null;
    const press = () => { down = performance.now(); };
    const click = (event: MouseEvent) => {
      const at = down ?? performance.now();
      down = null;
      if (event.detail === 0 || at > until || !(event.target as Element).closest("#game-end")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("click", click, true);
    };
  }, [open, sudden]);
}
