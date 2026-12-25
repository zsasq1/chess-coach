import { PIECES, useLook } from "@/lib/look";
import { asset } from "@/lib/site";
import { loadBoard } from "./LazyBoard";

/** Safari забывает картинку, как только последняя такая фигура сойдёт с поля, и грузит её снова: фигура на миг пропадает. Поэтому держим все здесь. */
const kept = new Map<string, HTMLImageElement>();

/** Загружает доску и фигуры заранее, чтобы экран с доской открылся сразу. Не вышло — доска загрузится сама, когда понадобится. */
export async function preloadBoard(): Promise<void> {
  void loadBoard().catch(() => undefined);
  await useLook.getState().load();
  // Свои доска и фигуры уже лежат в браузере, загружать нужно только стандартные.
  const { board, set } = useLook.getState();
  for (const name of [...(board ? [] : ["board"]), ...(set ? [] : PIECES)]) {
    if (kept.has(name)) continue;
    const image = new Image();
    image.onerror = () => kept.delete(name);
    image.src = asset(`/board/${name}.webp`);
    kept.set(name, image);
  }
}
