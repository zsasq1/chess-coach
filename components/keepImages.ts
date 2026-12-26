import { asset } from "@/lib/site";

/** Safari забывает картинку, как только она пропадает с экрана, и грузит её снова: на миг на её месте пусто. Поэтому держим все здесь. */
const kept = new Map<string, HTMLImageElement>();

/** Загружает картинки сайта заранее и не даёт браузеру их забыть. */
export function keepImages(paths: string[]): void {
  for (const path of paths) {
    if (kept.has(path)) continue;
    const image = new Image();
    image.onerror = () => kept.delete(path);
    image.src = asset(path);
    kept.set(path, image);
  }
}
