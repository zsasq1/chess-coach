import { PIECES, useLook } from "@/lib/look";
import { asset } from "@/lib/site";
import { loadBoard } from "./LazyBoard";

/** Загружает доску и фигуры заранее, чтобы экран с доской открылся сразу. Не вышло — доска загрузится сама, когда понадобится. */
export async function preloadBoard(): Promise<void> {
  void loadBoard().catch(() => undefined);
  await useLook.getState().load();
  // Свои доска и фигуры уже лежат в браузере, загружать нужно только стандартные.
  const { board, set } = useLook.getState();
  for (const name of [...(board ? [] : ["board"]), ...(set ? [] : PIECES)]) new Image().src = asset(`/board/${name}.webp`);
}
