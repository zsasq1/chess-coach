import { create } from "zustand";
import { erase, read, write } from "./local/store";
import { READY_SOURCE } from "./look-source";

/**
 * Доска и фигуры из чужого репозитория на GitHub.
 * Картинки загружаются только в браузер игрока: в проект и на сайт они не попадают.
 */
const KEY = "look";
export const PIECES = ["w", "b"].flatMap((color) => ["P", "N", "B", "R", "Q", "K"].map((type) => color + type));
const BOARD_SIZE = 1200;

/** ref — версия репозитория; не указана — берём последнюю. */
export type Source = { repo: string; ref?: string; boards: string[]; sets: string[] };
type Place = Pick<Source, "repo" | "ref">;
/** Байты, а не Blob: Blob Safari хранит не всегда. */
type Picture = { type: string; data: ArrayBuffer };
type Saved = {
  source: Source;
  board: { name: string; image: Picture } | null;
  set: { name: string; images: Record<string, Picture> } | null;
};

/** "https://github.com/автор/проект.git" → "автор/проект". */
export function parseRepo(link: string): string | null {
  const match = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(link.trim());
  return match && `${match[1]}/${match[2]}`;
}

/** Доски лежат в boards/, наборы — в pieces/<имя>/wk.png. Неполные наборы пропускаем. */
export function readTree(paths: string[]): Pick<Source, "boards" | "sets"> {
  const files = new Set(paths);
  const names = new Set(paths.flatMap((path) => /^pieces\/([^/]+)\/wk\.png$/.exec(path)?.[1] ?? []));
  return {
    boards: paths.flatMap((path) => /^boards\/([^/]+\.(?:png|jpe?g|webp))$/.exec(path)?.[1] ?? []),
    sets: [...names].filter((name) => PIECES.every((piece) => files.has(pieceFile(name, piece)))),
  };
}

const pieceFile = (set: string, piece: string) => `pieces/${set}/${piece.toLowerCase()}.png`;
const rawUrl = ({ repo, ref = "HEAD" }: Place, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path.split("/").map(encodeURIComponent).join("/")}`;
export const pieceUrl = (place: Place, set: string, piece: string) => rawUrl(place, pieceFile(set, piece));

async function get(url: string): Promise<Response> {
  const response = await fetch(url).catch(() => null);
  if (!response) throw new Error("Нет связи с GitHub. Проверь интернет");
  if (response.status === 404) throw new Error("Такого открытого репозитория или файла нет. Проверь ссылку");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub просит подождать. Попробуй через час");
  if (!response.ok) throw new Error("GitHub не ответил. Попробуй ещё раз");
  return response;
}

async function image(place: Place, path: string, limit = Infinity): Promise<Picture> {
  const blob = await (await get(rawUrl(place, path))).blob();
  const bitmap = await createImageBitmap(blob).catch(() => null);
  if (!bitmap) throw new Error("Картинка повреждена. Выбери другую");
  if (bitmap.width <= limit) return picture(blob);
  // Доски весят до 5 МБ: уменьшаем, чтобы телефон не тормозил.
  const canvas = document.createElement("canvas");
  canvas.width = limit;
  canvas.height = Math.round((bitmap.height * limit) / bitmap.width);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
  return picture(small ?? blob);
}

const picture = async (blob: Blob): Promise<Picture> => ({ type: blob.type, data: await blob.arrayBuffer() });

const shown = new Map<string, string>();

/** Картинку подхватывают PieceImage и доска: они читают эти переменные CSS. */
function show(name: string, image: Picture | undefined): void {
  const before = shown.get(name);
  const { style } = document.documentElement;
  if (image) {
    const url = URL.createObjectURL(new Blob([image.data], { type: image.type }));
    style.setProperty(name, `url(${url})`);
    shown.set(name, url);
  } else {
    style.removeProperty(name);
    shown.delete(name);
  }
  if (before) URL.revokeObjectURL(before);
}
const showBoard = (saved: Saved | null) => show("--board-image", saved?.board?.image);
const showSet = (saved: Saved | null) => PIECES.forEach((piece) => show(`--piece-${piece}`, saved?.set?.images[piece]));

type LookState = {
  source: Source;
  board: string | null;
  set: string | null;
  busy: boolean;
  error: string | null;
  load(): Promise<void>;
  connect(link: string): Promise<void>;
  /** null — стандартные. */
  pickBoard(name: string | null): Promise<void>;
  pickSet(name: string | null): Promise<void>;
  /** Стандартные доска и фигуры. Список, из которого выбирали, остаётся. */
  reset(): Promise<void>;
  /** Забыть свою ссылку и вернуться к готовому списку. */
  disconnect(): Promise<void>;
};

export const useLook = create<LookState>((set) => {
  let saved: Saved | null = null;
  let loading: Promise<void> | null = null;

  const publish = () => set({ source: saved?.source ?? READY_SOURCE, board: saved?.board?.name ?? null, set: saved?.set?.name ?? null });

  /** Действия идут по очереди, чтобы быстрые нажатия не перемешали картинки. */
  let queue = Promise.resolve();
  const run = (work: () => Promise<void>): Promise<void> =>
    (queue = queue.then(async () => {
      set({ busy: true, error: null });
      try {
        await work();
      } catch (error) {
        set({ error: (error as Error).message });
      }
      set({ busy: false });
    }));

  async function keep(next: Saved): Promise<void> {
    saved = next;
    publish();
    await write("values", next, KEY).catch(() => {
      throw new Error("Браузер не дал сохранить картинки: после перезагрузки вернётся стандартный вид");
    });
  }

  const current = (): Saved => saved ?? { source: READY_SOURCE, board: null, set: null };

  async function forget(): Promise<void> {
    saved = null;
    showBoard(null);
    showSet(null);
    publish();
    await erase("values", KEY);
  }

  return {
    source: READY_SOURCE,
    board: null,
    set: null,
    busy: false,
    error: null,
    load: () =>
      (loading ??= (async () => {
        // Нет доступа к хранилищу — остаётся стандартный вид.
        saved = (await read<Saved>("values", KEY).catch(() => undefined)) ?? null;
        if (!saved) return;
        // Раньше эту же ссылку вводили руками: берём готовый список, выбранный вид остаётся.
        if (saved.source.repo === READY_SOURCE.repo) saved = { ...saved, source: READY_SOURCE };
        showBoard(saved);
        showSet(saved);
        publish();
      })()),
    connect: (link) =>
      run(async () => {
        const repo = parseRepo(link);
        if (!repo) throw new Error("Нужна ссылка вида https://github.com/автор/проект");
        const { tree } = (await (await get(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`)).json()) as {
          tree: { path: string }[];
        };
        const found = readTree(tree.map(({ path }) => path));
        if (!found.boards.length && !found.sets.length) throw new Error("В этом репозитории нет папок boards и pieces с картинками");
        await keep({ source: { repo, ...found }, board: null, set: null });
      }),
    pickBoard: (name) =>
      run(async () => {
        const now = current();
        const board = name && { name, image: await image(now.source, `boards/${name}`, BOARD_SIZE) };
        const next = { ...now, board: board || null };
        showBoard(next);
        await keep(next);
      }),
    pickSet: (name) =>
      run(async () => {
        const now = current();
        const images = name && Object.fromEntries(await Promise.all(PIECES.map(async (piece) => [piece, await image(now.source, pieceFile(name, piece))])));
        const next = { ...now, set: name ? { name, images } : null };
        showSet(next);
        await keep(next);
      }),
    reset: () =>
      run(async () => {
        const { source } = current();
        if (source.repo === READY_SOURCE.repo) return forget();
        const next = { source, board: null, set: null };
        showBoard(next);
        showSet(next);
        await keep(next);
      }),
    disconnect: () => run(forget),
  };
});
