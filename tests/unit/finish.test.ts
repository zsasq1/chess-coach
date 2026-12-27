import { describe, expect, it } from "vitest";
import type { MoveClass } from "@/lib/engine/classify";
import { highlights } from "@/lib/game/highlights";

const tiles = (player: Partial<Record<MoveClass, number>>) => highlights({ counts: { player, coach: { brilliant: 9, blunder: 9 } } }).map(({ cls, n }) => `${cls} ${n}`);

describe("три плитки со счётом ходов", () => {
  it("два самых ценных хороших вида и худший из плохих", () => {
    expect(tiles({ book: 4, good: 3, excellent: 5, best: 7, inaccuracy: 2, mistake: 1, blunder: 2 })).toEqual(["best 7", "excellent 5", "blunder 2"]);
    expect(tiles({ best: 7, excellent: 5, great: 1, miss: 1, mistake: 3 })).toEqual(["great 1", "best 7", "miss 1"]);
    expect(tiles({ brilliant: 1, tricky: 2, best: 9, inaccuracy: 4 })).toEqual(["brilliant 1", "tricky 2", "inaccuracy 4"]);
    expect(tiles({ good: 2, book: 5, mistake: 1 })).toEqual(["good 2", "book 5", "mistake 1"]);
  });
  it("чего не было, добирается нулём, а плиток всегда три", () => {
    expect(tiles({})).toEqual(["best 0", "excellent 0", "blunder 0"]);
    expect(tiles({ forced: 2 })).toEqual(["best 0", "excellent 0", "blunder 0"]);
    expect(tiles({ best: 3 })).toEqual(["best 3", "excellent 0", "blunder 0"]);
    expect(tiles({ excellent: 3 })).toEqual(["excellent 3", "best 0", "blunder 0"]);
    expect(tiles({ book: 3, blunder: 1 })).toEqual(["book 3", "best 0", "blunder 1"]);
  });
});
