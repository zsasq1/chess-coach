import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { usageCost } from "@/lib/coach/ai";
import { reviewRequest } from "@/lib/coach/schema";
import { classCounts, keyMoments, ownSummary, reviewInput } from "@/lib/game/review";
import { addPoints } from "@/lib/game/skills";
import type { MoveRecord, SavedGame } from "@/lib/game/types";

function saved(sans: [string, Partial<MoveRecord>?][]): SavedGame {
  const chess = new Chess();
  const moves = sans.map(([san, extra]) => {
    const move = chess.move(san);
    return { uci: move.from + move.to, san, fen: move.after, by: move.color === "w" ? "player" : "coach", white: 0.5, score: "0.0", ...extra } as MoveRecord;
  });
  return {
    id: "1", playerColor: "w", level: 700, startFen: new Chess().fen(), moves, chat: [], outcome: "loss",
    reason: "Мат.", opening: null, accuracy: 70, summary: null,
  } as SavedGame;
}

describe("разбор партии", () => {
  const game = saved([
    ["e4", { cls: "best", loss: 0 }], ["e5"],
    ["Qh5", { cls: "mistake", loss: 0.12 }], ["Nc6"],
    ["Qxf7+", { cls: "blunder", loss: 0.4, notes: ["Ферзь f7 попадает под бой: я могу забрать его королём."] }], ["Kxf7"],
  ]);

  it("ключевые моменты идут в порядке партии, при нехватке места остаются самые дорогие", () => {
    expect(keyMoments(game).map((m) => [m.moveNumber, m.spoken])).toEqual([[2, "ферзь h5"], [3, "ферзь бьёт на f7"]]);
    expect(keyMoments(game, 1).map((m) => m.moveNumber)).toEqual([3]);
    expect(classCounts(game.moves)).toEqual({ best: 1, mistake: 1, blunder: 1 });
  });

  it("итог без ИИ называет главный зевок и подходящий урок", () => {
    const summary = ownSummary(game);
    expect(summary.good).toContain("1 из 3");
    expect(summary.mistake).toContain("ход 3, ферзь бьёт на f7");
    expect(summary.practice).toContain("Висящие фигуры");
  });

  it("хвалит только за победу или ничью и не за два хода, а без ходов разбирать нечего", () => {
    const quiet = (outcome: SavedGame["outcome"], count: number) => {
      const sans = ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7"].slice(0, count);
      return ownSummary({ ...saved(sans.map((san) => [san, { cls: "good", loss: 0.03 }])), outcome }).mistake;
    };
    expect([quiet("win", 10), quiet("draw", 10)]).toEqual(Array(2).fill("Серьёзных ошибок не было. Отличная работа!"));
    for (const words of [quiet("loss", 10), quiet("loss", 2), quiet("win", 2), quiet(null, 10)]) expect(words).not.toMatch(/[Оо]тличн/);
    // Бот сходил первым, а ученик сразу сдался.
    const none = ownSummary({ ...saved([["e4", { cls: "book", loss: 0, by: "coach" }]]), playerColor: "b" });
    expect(none.mistake).toBe("Разбирать пока нечего: в этой партии нет твоих ходов.");
    expect(Object.values(none).join(" ")).not.toMatch(/сыграна до конца|вилк/);
  });

  it("запрос к ИИ проходит проверку сервера, даже если ошибок не было", () => {
    expect(reviewRequest.safeParse(reviewInput(game)).success).toBe(true);
    expect(reviewRequest.safeParse(reviewInput(saved([["e4", { cls: "best", loss: 0 }], ["e5"]]))).success).toBe(true);
  });
});

it("расход считается по тарифу, для неизвестной модели берётся самый дорогой", () => {
  const usage = { prompt_tokens: 1_000_000, prompt_cache_hit_tokens: 500_000, completion_tokens: 100_000, total_tokens: 1_100_000 };
  expect(usageCost("deepseek-flash", usage)).toBeCloseTo(0.003 + 0.15 + 0.12);
  expect(usageCost("новая-модель", usage)).toBeGreaterThan(usageCost("deepseek-flash", usage));
});

it("очки навыков за одну партию засчитываются один раз", () => {
  const first = addPoints(null, { gameId: "a", points: { fork: 2 } });
  expect(addPoints(first, { gameId: "a", points: { fork: 2 } })).toEqual(first);
  expect(addPoints(first, { gameId: "b", points: { fork: 1, castle: 1 } }).points).toEqual({ fork: 3, castle: 1 });
});
