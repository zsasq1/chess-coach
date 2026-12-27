import { Chess, DEFAULT_POSITION, type Color } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import data from "@/data/openings-book.json";
import { BOTS, botOf } from "@/lib/bots";
import { HABITS } from "@/lib/bots/habits";
import { chooseBotMove } from "@/lib/bots/play";
import { moveFromUci, parseUci } from "@/lib/chess/notation";
import { createBook } from "@/lib/chess/openings";
import type { Analysis, SearchOptions, UciEngine } from "@/lib/engine/uci";
import { STYLES } from "@/lib/game/styles";
import { nodeEngine } from "@/scripts/node-engine";

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bot = (id: string) => botOf(id)!;
const book = createBook(data as never);

/** Движок, который видит в позиции только эти ходы, от лучшего к худшему. */
function fakeEngine(moves: [string, number][]) {
  const calls: SearchOptions[] = [];
  const analyse = async (fen: string, options: SearchOptions): Promise<Analysis> => {
    calls.push(options);
    return { fen, best: moves[0][0], lines: moves.map(([uci, cp]) => ({ depth: 5, cp, mate: null, pv: [uci] })) };
  };
  return { engine: { analyse } as unknown as UciEngine, calls };
}

/** Как часто бот выбирает каждый ход. */
async function shares(id: string, fen: string, moves: [string, number][]): Promise<Record<string, number>> {
  const { engine } = fakeEngine(moves);
  const random = seeded(42);
  const seen: Record<string, number> = Object.fromEntries(moves.map(([uci]) => [uci, 0]));
  for (let i = 0; i < 300; i++) seen[await chooseBotMove(engine, fen, bot(id), { random })] += 1 / 300;
  return seen;
}

describe("список ботов", () => {
  it("имена для адресов разные и простые, рейтинги растут", () => {
    expect(new Set(BOTS.map(({ id }) => id)).size).toBe(BOTS.length);
    expect(new Set(BOTS.map(({ name }) => name)).size).toBe(BOTS.length);
    for (const [i, { id, name, against, rating, style }] of BOTS.entries()) {
      // «против Гоши»: то же имя в другом падеже.
      expect(against, name).not.toBe(name);
      expect(against[0]).toBe(name[0]);
      for (const word of against.split(" ")) expect(word).toMatch(/[аыи]$/);
      expect(id).toMatch(/^[a-z]{2,20}$/);
      expect(STYLES).toContain(style);
      expect(rating).toBeGreaterThanOrEqual(100);
      expect(rating).toBeLessThanOrEqual(3000);
      if (i) expect(rating, id).toBeGreaterThan(BOTS[i - 1].rating);
    }
    for (const id of Object.keys(HABITS)) expect(botOf(id), id).not.toBeNull();
  });
});

describe("сила", () => {
  // Четыре спокойных хода и четыре, после которых фигуру заберут даром.
  const FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 20";
  const MOVES: [string, number][] = [["f1b5", 30], ["d2d4", 20], ["b1c3", 15], ["h2h3", 0], ["f3e5", -230], ["f1a6", -300], ["f3g5", -320], ["f3h4", -320]];

  it("чем слабее бот, тем чаще он отдаёт фигуру", async () => {
    const lost = async (id: string) => {
      const seen = await shares(id, FEN, MOVES);
      return MOVES.filter(([, cp]) => cp < -200).reduce((sum, [uci]) => sum + seen[uci], 0);
    };
    const [tyoma, lida, artur, marina] = [await lost("tyoma"), await lost("lida"), await lost("artur"), await lost("marina")];
    expect(tyoma).toBeGreaterThan(0.4);
    expect(lida).toBeLessThan(0.3);
    expect(artur).toBeLessThan(lida);
    expect(marina).toBeLessThan(0.03);
  });

  it("мат в один ход слабые видят чаще, чем пропускают, а сильные не пропускают", async () => {
    // Лишний ферзь: Гошу манит пешка a7, а мат — на восьмой линии.
    const fen = "6k1/p4ppp/8/8/8/8/5PPP/Q3R1K1 w - - 0 30";
    const moves: [string, number][] = [["e1e8", 9000], ["a1a7", 1200], ["a1b1", 1100], ["g2g3", 1100], ["h2h3", 1100]];
    const rates = await Promise.all(BOTS.map(async ({ id }) => (await shares(id, fen, moves)).e1e8));
    for (const [i, rate] of rates.entries()) expect(rate, BOTS[i].id).toBeGreaterThan(0.5);
    for (const [i, { rating, id }] of BOTS.entries()) if (rating >= 1300) expect(rates[i], id).toBeCloseTo(1);
  });

  it("сильным силу ограничивает сам движок, а Атому никто: не дольше секунды на ход", async () => {
    const ask = async (id: string) => {
      const { engine, calls } = fakeEngine(MOVES);
      await chooseBotMove(engine, FEN, bot(id));
      return calls;
    };
    expect(await ask("lev")).toMatchObject([{ elo: 1800 }]);
    expect(await ask("vera")).toMatchObject([{ elo: 2100 }]);
    const [atom, ...more] = await ask("atom");
    expect(more).toEqual([]);
    expect(atom.elo).toBeUndefined();
    expect(atom.depth).toBeUndefined();
    expect(atom.movetime).toBeGreaterThanOrEqual(500);
    expect(atom.movetime).toBeLessThanOrEqual(1000);
  });
});

describe("повадки", () => {
  it("Тёма хватает и ходит конём, Лида не видит нападения, Марина не пропускает зевок", async () => {
    // Одинаково хорошие ходы: конь, взятие и две тихие пешки.
    const open = "rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 20";
    const tyoma = await shares("tyoma", open, [["a2a3", 0], ["h2h3", 0], ["e4d5", 0], ["b1c3", 0], ["e1e2", 0]]);
    expect(tyoma.b1c3).toBeGreaterThan(1.5 * tyoma.h2h3);
    expect(tyoma.e4d5).toBeGreaterThan(1.2 * tyoma.h2h3);
    expect(tyoma.e1e2).toBeLessThan(0.05);

    // Конь f6 под боем: уйти им и сходить пешкой движок ценит одинаково, но Лида про коня не вспоминает.
    const fork = "rnbqkb1r/pppp1ppp/5n2/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 20";
    const lida = await shares("lida", fork, [["a7a6", 0], ["h7h6", 0], ["f6d5", 0]]);
    expect(lida.f6d5).toBeLessThan(0.5 * lida.h7h6);

    // Ферзь d5 стоит без защиты.
    const free = "rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 20";
    expect((await shares("marina", free, [["c3d5", 900], ["g1f3", 40], ["d2d4", 40]])).c3d5).toBeCloseTo(1);
  });

  it("ферзя за выход Соня не отдаёт", async () => {
    // Чёрный конь f6 бьёт h5 и g4.
    const fen = "rnbqkb1r/pppp1ppp/5n2/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 2 3";
    const seen = await shares("sonya", fen, [["b1c3", 30], ["d1f3", -10], ["d1h5", -850], ["d1g4", -850]]);
    expect(seen.d1f3).toBeGreaterThan(0.95);
  });
});

describe("с настоящим движком", () => {
  let real: UciEngine;
  beforeAll(async () => void (real = await nodeEngine()));
  afterAll(() => real.close());

  // Дебюты идут первыми: движок ещё ничего не помнит, поиск ограничен глубиной, и партии каждый раз одни и те же.
  /** Начало партии против разумных ответов. Возвращает ходы бота. */
  async function opening(id: string, color: Color, seed: number, moves: number): Promise<string[]> {
    const chess = new Chess();
    const random = seeded(seed);
    const mine: string[] = [];
    while (mine.length < moves && !chess.isGameOver()) {
      const own = chess.turn() === color;
      const uci = own ? await chooseBotMove(real, chess.fen(), bot(id), { random }) : (await real.analyse(chess.fen(), { depth: 5 })).best!;
      chess.move(parseUci(uci));
      if (own) mine.push(uci);
    }
    return mine;
  }

  it.each(["w", "b"] as const)("Соня выводит ферзя к четвёртому ходу: %s", async (color) => {
    let early = 0;
    for (let seed = 1; seed <= 6; seed++) {
      if ((await opening("sonya", color, seed * 101, 4)).some((uci) => uci.startsWith(color === "w" ? "d1" : "d8"))) early++;
    }
    expect(early).toBeGreaterThanOrEqual(5);
  });

  it.each([
    ["w", ["d2d4", "c1f4", "e2e3", "g1f3", "c2c3", "f1d3", "b1d2"]],
    ["b", ["c7c6", "d7d5", "e7e6", "g8f6", "b8d7", "f8e7", "e8g8"]],
  ] as const)("Артур строит одну и ту же расстановку: %s", async (color, plan) => {
    let done = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const moves = await opening("artur", color, seed * 77, 10);
      expect(moves[0]).toBe(plan[0]);
      done += plan.filter((step) => moves.includes(step)).length;
    }
    // Соперник мешает, поэтому не всегда все семь.
    expect(done / 4).toBeGreaterThanOrEqual(4);
  });

  it.each(BOTS.map(({ id }) => id))("допустимый ход в любой позиции: %s", async (id) => {
    const positions = [
      DEFAULT_POSITION,
      "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
      // Шах, превращение и единственный ход.
      "rnbqkbnr/ppp2ppp/3p4/1B2p3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 3",
      "8/P5k1/8/8/8/8/6K1/8 w - - 0 60",
      "7k/8/8/8/8/8/4q3/7K w - - 0 60",
    ];
    // Думает недолго: нужны допустимые ходы, а не сильные.
    const analyse = (fen: string, options: SearchOptions) => real.analyse(fen, { ...options, movetime: Math.min(40, options.movetime ?? 40) });
    const quick = { analyse } as unknown as UciEngine;
    for (const fen of positions) {
      const uci = await chooseBotMove(quick, fen, bot(id), { random: seeded(5), isBook: book.has, gambits: book, played: [fen] });
      expect(moveFromUci(fen, uci), `${fen} ${uci}`).not.toBeNull();
    }
  });
});
