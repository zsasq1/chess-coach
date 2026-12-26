import { PGlite } from "@electric-sql/pglite";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { COURSES } from "@/data/openings";
import data from "@/data/openings-book.json";
import { moveFromUci, positionKey } from "@/lib/chess/notation";
import { createBook } from "@/lib/chess/openings";
import { offersPawn } from "@/lib/chess/tactics";
import { buildFacts } from "@/lib/coach/facts";
import { movePrompt } from "@/lib/coach/prompt";
import { templateComment } from "@/lib/coach/templates";
import { TABLES } from "@/lib/db/tables";
import { chooseOpponentMove, pickWeakMove, weaknessFor } from "@/lib/engine/opponent";
import type { Analysis, EngineLine, SearchOptions, UciEngine } from "@/lib/engine/uci";
import { buildReport, stepOf } from "@/lib/game/report";
import { useGame } from "@/lib/game/store";
import { STYLE_WORDS, STYLES, type Style } from "@/lib/game/styles";
import type { MoveRecord, SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({ engine: null as UciEngine | null }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const line = (uci: string, cp: number): EngineLine => ({ depth: 5, cp, mate: null, pv: [uci] });
const book = createBook(data as never, COURSES);

/** Движок, который видит в позиции только эти ходы. usual — ход собственной настройки Stockfish. */
function fakeEngine(moves: [string, number][], usual = moves[0][0]) {
  const calls: SearchOptions[] = [];
  const analyse = async (fen: string, options: SearchOptions): Promise<Analysis> => {
    calls.push(options);
    return { fen, best: options.elo ? usual : moves[0][0], lines: moves.map(([uci, cp]) => line(uci, cp)) };
  };
  return { engine: { analyse } as unknown as UciEngine, calls };
}

/** Как часто характер выбирает каждый ход. */
async function shares(style: Style, level: number, fen: string, moves: [string, number][], usual?: string): Promise<Record<string, number>> {
  const { engine } = fakeEngine(moves, usual);
  const random = seeded(42);
  const total = 200;
  const seen: Record<string, number> = Object.fromEntries(moves.map(([uci]) => [uci, 0]));
  for (let i = 0; i < total; i++) seen[await chooseOpponentMove(engine, fen, level, { style, random })]++;
  return Object.fromEntries(Object.entries(seen).map(([uci, times]) => [uci, times / total]));
}

describe("обычный не изменился", () => {
  it("те же ходы при тех же случайных числах, что и до появления характеров", () => {
    const lines = [["a", 40], ["b", 10], ["c", -60], ["d", -150], ["e", -400], ["f", -900]].map(([uci, cp]) => line(uci as string, cp as number));
    const run = (level: number) => {
      const random = seeded(level);
      return Array.from({ length: 40 }, () => pickWeakMove(lines, weaknessFor(level), random)).join("");
    };
    expect(run(400)).toBe("dcdcedeebddadccefbcbacaecafcaaddcbcdcdba");
    expect(run(700)).toBe("baaaacadbddbdddcadbcdbebbbbbbbbbdccdcaab");
    expect(run(1200)).toBe("cabbcbbcabababbbdccaababbaccacacbcbdbaba");
  });

  it("спрашивает движок так же, как раньше, и гамбиты не ищет", async () => {
    const gambits = { gambits: vi.fn(() => ["e2e4"]), isGambit: vi.fn(() => true) };
    const ask = async (level: number, isBook?: () => boolean) => {
      const { engine, calls } = fakeEngine([["d2d4", 20], ["e2e4", 15]]);
      await chooseOpponentMove(engine, DEFAULT_POSITION, level, { random: seeded(1), gambits, played: [DEFAULT_POSITION], isBook });
      return calls;
    };
    const signal = undefined;
    expect(await ask(700)).toEqual([{ multiPv: 20, depth: weaknessFor(700).depth, movetime: 600, signal }]);
    expect(await ask(1600)).toEqual([{ elo: 1600, movetime: 350, depth: 12, signal }]);
    expect(await ask(700, () => true)).toEqual([{ multiPv: 8, depth: 9, movetime: 400, signal }]);
    expect(gambits.gambits).not.toHaveBeenCalled();
    expect(gambits.isGambit).not.toHaveBeenCalled();
  });
});

describe("выбор хода", () => {
  // Конь f3 может побить пешку e5, но ход слоном заметно сильнее.
  const POISON = "r1bqk1nr/ppp2ppp/2np4/2b1p3/4P3/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 0 8";
  const poison: [string, number][] = [["f1e2", 30], ["c1e3", 25], ["b1c3", 20], ["h2h3", 10], ["f3e5", -70]];

  it.each([700, 1000])("жадный хватает отравленную пешку, обычный почти никогда, уровень %i", async (level) => {
    const [greedy, normal] = await Promise.all([shares("greedy", level, POISON, poison), shares("normal", level, POISON, poison)]);
    expect(greedy.f3e5).toBeGreaterThan(0.6);
    expect(normal.f3e5).toBeLessThan(0.25);
  });

  it.each([700, 1200, 1600])("но ферзя за пешку не отдаёт, уровень %i", async (level) => {
    // Ферзь d1 может взять защищённую пешку d6.
    const fen = "rnbqkbnr/ppp2ppp/3p4/4p3/4P3/8/PPP2PPP/RNBQKBNR w KQkq - 0 8";
    const moves = new Chess(fen).moves({ verbose: true }).map(({ from, to }): [string, number] => [from + to, from + to === "d1d6" ? -850 : 20]);
    expect((await shares("greedy", level, fen, moves)).d1d6).toBeLessThan(0.03);
  });

  it("атакующий идёт к королю и не меняется", async () => {
    const fen = "r1bq1rk1/ppp2ppp/2n2n2/3p4/1b1P4/2NB1N2/PPP2PPP/R1BQ1RK1 w - - 6 8";
    const quiet: [string, number][] = [["c3b5", 20], ["f3g5", 10], ["a2a3", 20], ["d3e2", 5], ["f3d2", 5]];
    const [attack, normal] = await Promise.all([shares("attack", 1000, fen, quiet), shares("normal", 1000, fen, quiet)]);
    expect(attack.f3g5).toBeGreaterThan(0.4);
    expect(attack.f3g5).toBeGreaterThan(2 * normal.f3g5);
    expect(attack.f3d2).toBeLessThan(normal.f3d2);

    // Ферзя d5 защищает пешка e6: взятие — это размен ферзей.
    const trade = "r1b2rk1/ppp2ppp/2n1p3/3q4/3Q4/8/PPP2PPP/RNB2RK1 w - - 0 12";
    const moves: [string, number][] = [["d4d5", 20], ["d4g4", 0], ["d4e3", 0]];
    expect((await shares("attack", 1000, trade, moves)).d4d5).toBeLessThan((await shares("normal", 1000, trade, moves)).d4d5 / 2);
  });

  it("гамбитёр в середине игры отдаёт пешку за активность, но не две и не даром", async () => {
    // Ход пешкой e5 подставляет её под удар коня c6.
    const fen = "r1bqkb1r/pppp1ppp/2n2n2/8/3NP3/8/PPP2PPP/RNBQKB1R w KQkq - 0 8";
    expect(offersPawn(moveFromUci(fen, "e4e5")!)).toBe(true);
    const at = (cp: number): [string, number][] => [["b1c3", 30], ["f2f3", 25], ["d1d3", 20], ["e4e5", cp]];
    const share = async (style: Style, cp: number) => (await shares(style, 1000, fen, at(cp))).e4e5;
    expect(await share("gambit", 0)).toBeGreaterThan(1.8 * (await share("normal", 0)));
    // Компенсации нет совсем: пешка теряется даром.
    expect(await share("gambit", -200)).toBeLessThan(0.1);
  });

  it("от 1400: любимый ход вместо обычного, а если его нет, ходит обычный", async () => {
    expect((await shares("greedy", 1600, POISON, [["f1e2", 30], ["h2h3", 10], ["f3e5", 0]], "h2h3")).f3e5).toBe(1);
    expect((await shares("normal", 1600, POISON, [["f1e2", 30], ["h2h3", 10], ["f3e5", 0]], "h2h3")).h2h3).toBe(1);
    expect((await shares("greedy", 1600, POISON, [["f1e2", 30], ["h2h3", 10]], "h2h3")).h2h3).toBe(1);
  });

  it("от 1400: и в проигранной позиции атакующий не отдаёт ладью за шах", async () => {
    // Без ферзя и двух фигур: шансы и так почти нулевые, а ладья с шахом теряется даром.
    const fen = "3r2k1/5ppp/8/8/8/q4n2/5PPP/3R3K w - - 0 30";
    expect((await shares("attack", 1600, fen, [["d1b1", -1500], ["g2f3", -1550], ["d1d8", -2100]], "d1b1")).d1d8).toBe(0);
  });

  it("от 1400: характер не исправляет ошибок уровня и не тянет с матом", async () => {
    // Уровень проглядел, что пешка e5 отдана даром: жадный проглядит её вместе с ним.
    expect((await shares("greedy", 1600, POISON, [["f3e5", 200], ["f1e2", 30], ["h2h3", 10]], "h2h3")).f3e5).toBe(0);
    const { engine } = fakeEngine([["f3e5", 0], ["h2h3", 0]], "h2h3");
    const analyse = async (fen: string, options: SearchOptions) => {
      const result = await engine.analyse(fen, options);
      return { ...result, lines: result.lines.map((found) => ({ ...found, cp: null, mate: 2 })) };
    };
    expect(await chooseOpponentMove({ analyse } as unknown as UciEngine, POISON, 1600, { style: "greedy" })).toBe("h2h3");
  });

  it("мат в один ход: сильный тренер ставит всегда, слабый — чаще, чем пропускает", async () => {
    // Движку с ограничением силы все выигрыши равны, и он часто проходил мимо мата.
    const fen = "6k1/p4ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30";
    for (const style of STYLES) {
      const rate = async (level: number) => (await shares(style, level, fen, [["d1d8", 9000], ["d1d7", 1500], ["d1a4", 1500], ["g2g3", 1400]], "g2g3")).d1d8;
      expect(await rate(1300), style).toBe(1);
      expect(await rate(2000), style).toBe(1);
      expect(await rate(700), style).toBeGreaterThan(0.6);
    }
  });

  it("движок не вернул вариантов: ход всё равно есть", async () => {
    const [first] = new Chess(POISON).moves({ verbose: true });
    const move = (best: string | null, level: number, style: Style) => {
      const analyse = async (fen: string, options: SearchOptions): Promise<Analysis> => ({ fen, best: options.elo ? best : null, lines: [] });
      return chooseOpponentMove({ analyse } as unknown as UciEngine, POISON.replace("0 8", "0 4"), level, { style, isBook: book.has, gambits: book });
    };
    for (const style of STYLES.slice(1)) {
      expect(await move(null, 1000, style)).toBe(first.from + first.to);
      expect(await move("f1e2", 1600, style)).toBe("f1e2");
      expect(await move(null, 1600, style)).toBe(first.from + first.to);
    }
  });

  it.each([1000, 1600])("с характером позиции не повторяются: вечного шаха не будет, уровень %i", async (level) => {
    const fen = "k7/p7/8/8/Q7/8/8/6K1 w - - 0 30";
    const { engine } = fakeEngine([["g1f2", 0], ["a4d7", 0], ["g1h1", 0]]);
    const played = [moveFromUci(fen, "a4d7")!.after];
    const times = async (played: string[]) => {
      const random = seeded(3);
      let count = 0;
      for (let i = 0; i < 200; i++) if ((await chooseOpponentMove(engine, fen, level, { style: "attack", random, played })) === "a4d7") count++;
      return count;
    };
    expect(await times([])).toBeGreaterThan(60);
    expect(await times(played)).toBeLessThan(30);
    // И когда замена намного лучше повтора, она тоже годится.
    const better = fakeEngine([["g1f2", 200], ["a4d7", 0]], "a4d7").engine;
    if (level === 1600) expect(await chooseOpponentMove(better, fen, level, { style: "attack", played })).toBe("g1f2");
  });
});

describe("гамбиты в дебюте", () => {
  /** Ходы, которые гамбитёр выбирает в позиции после этих ходов. Движок в учебном варианте не нужен. */
  async function answers(sans: string): Promise<Set<string>> {
    const chess = new Chess();
    for (const san of sans.split(" ").filter(Boolean)) chess.move(san);
    const engine = { analyse: () => Promise.reject(new Error("учебный вариант известен без движка")) } as unknown as UciEngine;
    const random = seeded(7);
    const found = new Set<string>();
    for (let i = 0; i < 60; i++) {
      found.add(moveFromUci(chess.fen(), await chooseOpponentMove(engine, chess.fen(), 700, { style: "gambit", random, isBook: book.has, gambits: book }))!.san);
    }
    return found;
  }

  it("белыми", async () => {
    expect(await answers("")).toEqual(new Set(["e4", "d4"]));
    expect(await answers("e4 e5")).toEqual(new Set(["f4", "Nf3", "d4", "Nc3"]));
    expect(await answers("e4 e5 Nf3 Nc6 Bc4 Bc5")).toEqual(new Set(["b4"]));
    expect(await answers("e4 c5")).toEqual(new Set(["d4"]));
    expect(await answers("d4 d5")).toEqual(new Set(["c4"]));
  });
  it("чёрными", async () => {
    expect(await answers("e4")).toEqual(new Set(["d5", "e5"]));
    expect(await answers("e4 d5 exd5 Nf6 c4")).toEqual(new Set(["e6"]));
    expect(await answers("e4 e5 Nf3")).toEqual(new Set(["d5"]));
    expect(await answers("d4 Nf6 c4")).toEqual(new Set(["c5", "e5"]));
    expect(await answers("d4 d5 c4")).toEqual(new Set(["e5"]));
  });
  it("чужие ходы учебных вариантов сам не делает", () => {
    // В северном гамбите чёрные берут на d4: чёрным такой ход не подсказываем.
    const chess = new Chess();
    for (const san of ["e4", "e5", "d4"]) chess.move(san);
    expect(book.gambits!(positionKey(chess.fen()))).toEqual([]);
  });
  it("против незнакомого дебюта ищет гамбит в базе названий", async () => {
    // 1.f4: гамбит Фрома, ход e5, хуже лучшего на 40 сантипешек.
    const chess = new Chess();
    chess.move("f4");
    const { engine } = fakeEngine([["d7d5", 0], ["g8f6", 0], ["e7e5", -40], ["a7a6", -40]]);
    const random = seeded(5);
    let gambit = 0;
    for (let i = 0; i < 200; i++) if ((await chooseOpponentMove(engine, chess.fen(), 700, { style: "gambit", random, isBook: book.has, gambits: book })) === "e7e5") gambit++;
    expect(gambit).toBeGreaterThan(100);
  });
});

describe("слова тренера", () => {
  /** loss — сколько шансов ход отдал: настоящая жертва и пешка гамбита стоят недорого. */
  const facts = (style: Style | undefined, fenBefore: string, uci: string, loss?: number) =>
    buildFacts({ fen: moveFromUci(fenBefore, uci)!.after, playerColor: "b", opening: null, playerPoints: 0.5, paused: false, style, coach: { fenBefore, uci, threat: null, loss } });
  const OPEN = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
  // Конь берёт защищённую пешку e5 и сам попадает под удар.
  const GRAB = "r1bqk1nr/ppp2ppp/2np4/2b1p3/4P3/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 0 8";

  it("гамбитёр говорит, зачем отдал пешку, обычный говорит как прежде", () => {
    expect(templateComment(facts("gambit", OPEN, "f2f4", 0.07))).toBe("Мой ход: пешка f4. Отдаю пешку ради быстрой игры.");
    expect(templateComment(facts("gambit", OPEN, "f2f4", 0.3)), "зевок — не гамбит").toBe("Мой ход: пешка f4.");
    expect(templateComment(facts("normal", OPEN, "f2f4"))).toBe("Мой ход: пешка f4.");
    expect(templateComment(facts(undefined, OPEN, "f2f4"))).toBe("Мой ход: пешка f4.");
  });
  it("жадный не называет свою жадность жертвой ради атаки", () => {
    expect(templateComment(facts("normal", GRAB, "f3e5", 0.01))).toContain("Это жертва");
    for (const loss of [undefined, 0.3]) expect(templateComment(facts("normal", GRAB, "f3e5", loss)), "свой зевок тренер жертвой не называет").not.toContain("жертва");
    const greedy = templateComment(facts("greedy", GRAB, "f3e5"));
    expect(greedy).toBe("Мой ход: конь бьёт на e5. Не удержался, хотя конь теперь под боем.");
  });
  it("в отчёте отданная нарочно пешка — не зевок", () => {
    const { after } = moveFromUci(OPEN, "f2f4")!;
    const move: MoveRecord = { uci: "f2f4", san: "f4", by: "coach", fen: after, white: 0.4, score: "-1.0", cls: "inaccuracy", loss: 0.07, best: "g1f3" };
    const text = (style?: Style) => {
      const game: SavedGame = { id: "1", playerColor: "b", level: 900, style, startFen: OPEN, moves: [move], chat: [], outcome: "win", reason: null, opening: null, accuracy: null, summary: null };
      return stepOf(game, buildReport(game), 0).text;
    };
    expect(text("gambit")).toMatch(/^Пешку я отдал нарочно/);
    expect(text()).not.toContain("нарочно");
    expect(text("normal")).toBe(text());
  });
  it("ИИ узнаёт о роли, а в обычной партии запрос прежний", () => {
    expect(movePrompt(facts("greedy", OPEN, "f2f4"), [])).toContain(STYLE_WORDS.greedy.role);
    expect(movePrompt(facts("normal", OPEN, "f2f4"), [])).toBe(movePrompt(facts(undefined, OPEN, "f2f4"), []));
    expect(movePrompt(facts("normal", OPEN, "f2f4"), [])).not.toContain("моя_роль");
  });
  it("тексты короткие, на «ты» и без рода ученика", () => {
    for (const style of STYLES.slice(1)) {
      const { about, hello } = STYLE_WORDS[style];
      expect(about.length, about).toBeLessThanOrEqual(45);
      expect(hello!.length, hello!).toBeLessThanOrEqual(105);
      expect(hello).toMatch(/^Сегодня я /);
    }
  });
});

describe("характер партии", () => {
  const game = () => useGame.getState();
  const puts: SavedGame[] = [];
  let active: SavedGame | null = null;

  beforeAll(async () => {
    shared.engine = await nodeEngine();
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" && url.startsWith("/api/games/")) puts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(url.includes("active=1") ? active : { text: null, ok: true }), { status: 200 });
    });
  });
  afterAll(() => {
    shared.engine?.close();
    vi.unstubAllGlobals();
  });
  beforeEach(() => void (puts.length = 0));

  it("первая реплика: характер и совет, а у обычного прежние слова", () => {
    game().start({ color: "w", level: 700, style: "greedy" });
    expect(game().chat.map(({ text }) => text)).toEqual([`${STYLE_WORDS.greedy.hello} Твой ход.`]);
    game().start({ color: "w", level: 700 });
    expect(game().style).toBe("normal");
    expect(game().chat.map(({ text }) => text)).toEqual(["Начинаем! Думай сколько нужно, время не ограничено. Твой ход."]);
    const startFen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
    game().start({ color: "w", level: 700, startFen });
    expect(game().chat.map(({ text }) => text)).toEqual(["Продолжим с этой позиции. Твой ход."]);
    game().start({ color: "w", level: 700, startFen, style: "attack" });
    expect(game().chat[0].text).toBe(`${STYLE_WORDS.attack.hello} Твой ход.`);
  });

  it("если начинает тренер, он сначала говорит о себе, а потом называет ход", async () => {
    game().start({ color: "b", level: 700, style: "gambit" });
    await vi.waitFor(() => expect(game().chat).toHaveLength(1), { timeout: 15_000, interval: 20 });
    expect(game().chat[0].text).toMatch(new RegExp(`^${STYLE_WORDS.gambit.hello!.replace(/[.?]/g, "\\$&")} Мой ход: пешка [ed]4\\.`));
    await vi.waitFor(() => expect(puts.at(-1)?.chat).toHaveLength(1), { timeout: 5000 });
    expect(puts.at(-1)).toMatchObject({ level: 700, style: "gambit" });
  });

  it("сохранённая партия продолжается с тем же характером, а старая без него — как обычная", async () => {
    const chess = new Chess();
    const moves = ["e4", "e5"].map((san, i): MoveRecord => {
      const { from, to, after } = chess.move(san);
      return { uci: from + to, san, by: i ? "coach" : "player", fen: after, white: 0.5, score: "0.0", cls: "good" };
    });
    const saved: SavedGame = { id: "saved-game", playerColor: "w", level: 900, startFen: DEFAULT_POSITION, moves, chat: [], outcome: null, reason: null, opening: null, accuracy: null, summary: null };
    for (const [style, expected] of [["attack", "attack"], [undefined, "normal"]] as const) {
      active = { ...saved, style };
      useGame.setState({ phase: "loading" });
      await game().init();
      expect(game()).toMatchObject({ phase: "player", level: 900, style: expected });
    }
  });
});

describe("серверная база", () => {
  it("в уже созданной таблице появляется характер, прежние партии обычные", async () => {
    const db = new PGlite("memory://");
    // Первая команда создаёт таблицу такой, какой она была до характеров.
    expect(TABLES[0]).not.toContain("style");
    await db.exec(TABLES[0]);
    await db.exec(`insert into games (id, player_color, level, start_fen) values ('old-game', 'w', 700, '${DEFAULT_POSITION}')`);
    for (let i = 0; i < 2; i++) for (const statement of TABLES) await db.exec(statement);
    expect((await db.query("select id, style from games")).rows).toEqual([{ id: "old-game", style: "normal" }]);
    await db.close();
  });

  it("характер сохраняется, виден в списке, а старая вкладка его не стирает", async () => {
    vi.stubEnv("PGLITE_DIR", "memory://");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("APP_PASSWORD", "");
    const { GET, PUT } = await import("@/app/api/games/[id]/route");
    const list = await import("@/app/api/games/route");
    const params = (id: string) => ({ params: Promise.resolve({ id }) });
    const body = { playerColor: "w", level: 700, startFen: DEFAULT_POSITION, moves: [], chat: [], outcome: null, reason: null, opening: null, accuracy: null };
    const put = (id: string, extra: object) => PUT(new Request("http://local/", { method: "PUT", body: JSON.stringify({ ...body, ...extra }) }), params(id));
    const style = async (id: string) => (await (await GET(new Request("http://local/"), params(id))).json()).style;

    expect((await put("with-style", { style: "greedy" })).status).toBe(200);
    expect(await style("with-style")).toBe("greedy");
    expect((await put("with-style", { level: 800 })).status).toBe(200);
    expect(await style("with-style")).toBe("greedy");
    expect((await put("without-style", {})).status).toBe(200);
    expect(await style("without-style")).toBe("normal");
    expect((await put("with-style", { style: "злой" })).status).toBe(400);
    const rows = (await (await list.GET(new Request("http://local/api/games"), undefined)).json()) as { id: string; style: string }[];
    expect(Object.fromEntries(rows.map((row) => [row.id, row.style]))).toEqual({ "with-style": "greedy", "without-style": "normal" });
  });
});
