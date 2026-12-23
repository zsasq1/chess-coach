import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { lookAhead, premoveTargets } from "@/lib/chess/premove";

const targets = (fen: string, from: string) => premoveTargets(fen, from).sort();
const START = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

describe("куда можно пойти заранее", () => {
  it("обычные ходы, но не сквозь свои фигуры", () => {
    expect(targets(START, "g1")).toEqual(["e2", "f3", "h3"]);
    expect(targets(START, "a1")).toEqual([]);
    expect(targets(START, "f1")).toEqual(["a6", "b5", "c4", "d3", "e2"]);
  });

  it("на своё поле — только если соперник может там побить", () => {
    // Пешка d5 может забрать на e4, и конь заберёт в ответ. Пешку f2 никто не бьёт.
    const fen = "rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 0 2";
    expect(targets(fen, "c3")).toEqual(["a4", "b1", "b5", "d5", "e2", "e4"]);
    expect(targets(fen, "d1")).not.toContain("d2");
  });

  it("сквозь фигуру соперника — только если она может уйти", () => {
    // Конь d5 уйдёт и откроет линию ладье.
    expect(targets("3qk3/8/8/3n4/8/8/8/3RK3 b - - 0 1", "d1")).toContain("d8");
    // Пешка d5 упёрлась в пешку d4 и линию не откроет.
    expect(targets("3qk3/8/8/3p4/3P4/8/8/3RK3 b - - 0 1", "d1")).toEqual(["a1", "b1", "c1", "d2", "d3"]);
  });

  it("пешкой наискось — только туда, куда соперник может прийти, в том числе на проходе", () => {
    const fen = "4k3/4p3/8/3P4/8/8/8/4K3 b - - 0 1";
    expect(targets(fen, "d5")).toEqual(["d6", "e6"]);
    expect(targets("4k3/8/8/3P4/8/8/8/4K3 b - - 0 1", "d5")).toEqual(["d6"]);
  });

  it("поле короля соперника недоступно, чужой ход и мат тоже", () => {
    const check = "4k3/8/8/8/8/8/8/R3R1K1 b - - 0 1";
    expect(targets(check, "e1")).toContain("e7");
    expect(targets(check, "e1")).not.toContain("e8");
    expect(targets(START, "e7")).toEqual([]);
    expect(targets("R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1", "a8")).toEqual([]);
  });
});

describe("доска после ходов заранее", () => {
  it("цепочка: конь, слон, рокировка", () => {
    const moves = [{ from: "g1", to: "f3" }, { from: "f1", to: "c4" }] as const;
    const fen = lookAhead(START, [...moves]);
    expect(fen.split(" ")[1], "ходит по-прежнему соперник").toBe("b");
    expect(targets(fen, "e1")).toContain("g1");
    expect(lookAhead(START, [...moves, { from: "e1", to: "g1" }]).split(" ").slice(0, 3).join(" ")).toBe(
      "rnbqkbnr/pppppppp/8/8/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq",
    );
    expect(lookAhead(START, [])).toBe(START);
  });

  it("взятие в ответ на своём поле и превращение в ферзя", () => {
    expect(lookAhead("4k3/8/8/3p4/4P3/2N5/8/4K3 b - - 0 1", [{ from: "c3", to: "e4" }])).toMatch(/^4k3\/8\/8\/3p4\/4N3\/8\/8\/4K3 b/);
    expect(lookAhead("4k3/P7/8/8/8/8/8/4K3 b - - 0 1", [{ from: "a7", to: "a8" }])).toMatch(/^Q3k3\/8/);
  });

  it("ход, который ждёт подтверждения, делается по правилам", () => {
    const fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1";
    expect(lookAhead(fen, [{ from: "e5", to: "d6" }])).toMatch(/^4k3\/8\/3P4\/8\/8\/8\/8\/4K3 b/);
    const promotion = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    expect(lookAhead(promotion, [{ from: "a7", to: "a8", promotion: "n" }])).toMatch(/^N3k3/);
    expect(new Chess(lookAhead(promotion, [{ from: "a7", to: "a8" }])).get("a8")?.type).toBe("q");
  });
});
