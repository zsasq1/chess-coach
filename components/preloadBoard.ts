import { PIECES, useLook } from "@/lib/look";
import { keepImages } from "./keepImages";
import { loadBoard } from "./LazyBoard";

/** Картинки доски и фигур. Свои уже лежат в браузере, загружать нужно только стандартные. */
export async function preloadPieces(): Promise<void> {
  await useLook.getState().load();
  const { board, set } = useLook.getState();
  keepImages([...(board ? [] : ["board"]), ...(set ? [] : PIECES)].map((name) => `/board/${name}.webp`));
}

/** Загружает доску и фигуры заранее, чтобы экран с доской открылся сразу. Не вышло — доска загрузится сама, когда понадобится. */
export async function preloadBoard(): Promise<void> {
  void loadBoard().catch(() => undefined);
  await preloadPieces();
}
