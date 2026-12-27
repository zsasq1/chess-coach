import { assertReady, DEFAULT_BUDGET, statusOf, today, type AiStatus } from "../coach/status";
import { HttpError } from "../errors";
import { nextReview } from "../game/repetition";
import type { Progress } from "../game/levels";
import { addPoints, type SkillProgress } from "../game/skills";
import { DEFAULT_SETTINGS, sameMoves, type NewPuzzle, type Puzzle, type SavedGame } from "../game/types";
import { erase, read, readAll, write } from "./store";

/** Те же адреса и ответы, что у сервера в app/api, но всё происходит в браузере. */
type Call = { method: string; params: URLSearchParams; id: string; json: never; signal?: AbortSignal };
type Game = SavedGame & { updatedAt: string };

const KEY = "deepseek-key";
const newest = (a: Game, b: Game): number => b.updatedAt.localeCompare(a.updatedAt);

const status = async (): Promise<AiStatus> =>
  statusOf((await read<string>("values", KEY)) ?? null, (await read<number>("values", today())) ?? 0, DEFAULT_BUDGET);

/** Кусок с openai мог не скачаться: без сети это не отказ браузера сохранить данные. */
async function loadAi(): Promise<typeof import("./ai")> {
  try {
    return await import("./ai");
  } catch {
    throw new HttpError(503, "Не удалось загрузить тренера. Проверь интернет или обнови страницу", "unavailable");
  }
}

async function games({ method, params, id, json }: Call): Promise<unknown> {
  if (id) {
    const saved = await read<Game>("games", id);
    if (method === "DELETE") {
      await erase("games", id);
      return { ok: true };
    }
    if (method === "PUT") {
      // В другой вкладке партию уже закончили: поражение не должно снова стать начатой партией.
      if (saved?.outcome && !(json as SavedGame).outcome) return { ok: true };
      // Не передан итог — прежний остаётся. Отчёт дополняет законченную партию, но дату игры не меняет.
      // Партия с другом приходит с сервера игр уже законченной, иногда через несколько дней: у неё своё время.
      const { friend, updatedAt: played } = json as SavedGame;
      const updatedAt = saved?.outcome ? saved.updatedAt : ((friend && played) ?? new Date().toISOString());
      await write("games", { summary: saved?.summary ?? null, ...(json as object), id, updatedAt });
      return { ok: true };
    }
    if (!saved) throw new HttpError(404, "Такой партии нет");
    if (method === "PATCH") {
      const { moves } = json as Partial<SavedGame>;
      // Пока отчёт считал начатую партию, в другой вкладке её доиграли: оценки прежних ходов обрезали бы её.
      if (!moves || sameMoves(saved.moves, moves)) await write("games", { ...saved, ...(json as object) });
      return { ok: true };
    }
    return saved;
  }
  const all = (await readAll<Game>("games")).sort(newest);
  // Незаконченную партию с другом хранит сервер игр, а счёт с ним ведёт раздел «Друзья».
  if (params.has("active")) return all.find((game) => !game.outcome && !game.friend && Boolean(game.bot) === (params.get("active") === "bot")) ?? null;
  if (params.has("score")) {
    const finished = all.filter((game) => game.outcome && !game.friend && (game.bot ?? null) === params.get("bot") && game.id !== params.get("except"));
    const of = (outcome: string) => finished.filter((game) => game.outcome === outcome).length;
    return { player: of("win") + of("draw") / 2, coach: of("loss") + of("draw") / 2 };
  }
  return all.slice(0, 60).map((game) => ({ ...game, plies: game.moves.length, moves: undefined, chat: undefined }));
}

async function puzzles({ method, id, json }: Call): Promise<unknown> {
  if (method === "PATCH") {
    const puzzle = await read<Puzzle>("puzzles", Number(id));
    if (!puzzle) throw new HttpError(404, "Такой задачи нет");
    const next = nextReview(puzzle.stage, (json as { solved: boolean }).solved);
    await write("puzzles", { ...puzzle, stage: next.stage, dueAt: next.dueAt.toISOString() });
    return next;
  }
  const all = await readAll<Puzzle>("puzzles");
  if (method === "POST") {
    const puzzle = json as NewPuzzle;
    if (!all.some(({ fen }) => fen === puzzle.fen)) {
      await write("puzzles", { ...puzzle, stage: 0, dueAt: new Date().toISOString() });
    }
    return { ok: true };
  }
  const now = new Date().toISOString();
  const due = all.filter((puzzle) => puzzle.dueAt <= now).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  return { due: due.slice(0, 30), total: all.length };
}

async function lessons({ method, json }: Call): Promise<unknown> {
  const solved = (await read<Record<string, string[]>>("values", "lessons")) ?? {};
  if (method !== "POST") return solved;
  const { theme, puzzleId, solved: right } = json as { theme: string; puzzleId: string; solved: boolean };
  if (right) await write("values", { ...solved, [theme]: [...new Set([...(solved[theme] ?? []), puzzleId])] }, "lessons");
  return { ok: true };
}

async function levels({ method, json }: Call): Promise<unknown> {
  if (method !== "PUT") return (await read<Progress>("values", "levels")) ?? null;
  await write("values", json, "levels");
  return { ok: true };
}

async function skills({ method, json }: Call): Promise<unknown> {
  const saved = (await read<SkillProgress>("values", "skills")) ?? null;
  if (method !== "POST") return addPoints(saved);
  const next = addPoints(saved, json);
  await write("values", next, "skills");
  return next;
}

async function training({ method, id, json }: Call): Promise<unknown> {
  if (method !== "PUT") return (await read<object>("values", `training-${id}`)) ?? {};
  await write("values", json, `training-${id}`);
  return { ok: true };
}

async function settings({ method, json }: Call): Promise<unknown> {
  if (method === "PUT") {
    await write("values", json, "settings");
    return json;
  }
  return { ...DEFAULT_SETTINGS, ...(await read<object>("values", "settings")), canLogout: false };
}

async function key({ method, json, signal }: Call): Promise<unknown> {
  if (method === "DELETE") await erase("values", KEY);
  else {
    const value = String((json as { key: string }).key).trim();
    // openai нужен только при сохранении ключа: без него страницы не толстеют.
    const { verifyKey } = await loadAi();
    await verifyKey(value, signal);
    await write("values", value, KEY);
  }
  return status();
}

async function coach({ id, json, signal }: Call): Promise<unknown> {
  if (id === "status") return status();
  // Проверка ключа и лимита — до загрузки openai: без ключа тренер отвечает шаблонами.
  assertReady(await status());
  const apiKey = (await read<string>("values", KEY))!;
  const ai = await loadAi();
  if (id === "move") return ai.move(apiKey, json, signal);
  if (id === "review") return ai.review(apiKey, json, signal);
  return ai.chat(apiKey, json, signal);
}

const ROUTES: Record<string, (call: Call) => Promise<unknown>> = { games, puzzles, lessons, levels, skills, training, settings, key, coach };

export async function localFetch(path: string, method: string, json: unknown, signal?: AbortSignal | null): Promise<Response> {
  const url = new URL(path, "http://local");
  const [, , name, id = ""] = url.pathname.split("/");
  try {
    const result = await ROUTES[name]({ method, params: url.searchParams, id, json: json as never, signal: signal ?? undefined });
    return result instanceof Response ? result : Response.json(result);
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Запрос отменён", "AbortError");
    if (error instanceof HttpError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Браузер не дал сохранить данные. Проверь, что это не приватная вкладка" }, { status: 500 });
  }
}
