import { describe, expect, it } from "vitest";
import { endKings } from "@/lib/game/kings";

const MATE = "1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17";
const show = (playerColor: "w" | "b", outcome: "win" | "loss" | "draw" | null, fen = MATE) =>
  endKings({ playerColor, outcome }, fen).map(({ piece, column, row, act, side }) => `${piece} ${column},${row} ${act} ${side > 0 ? "вправо" : "влево"}`);

describe("короли в окне итога", () => {
  it("падает король проигравшего, к середине доски", () => {
    expect(show("w", "win")).toEqual(["bK 4,0 falls влево", "wK 2,7 stands вправо"]);
    expect(show("w", "loss")).toEqual(["bK 4,0 stands влево", "wK 2,7 falls вправо"]);
  });
  it("за чёрных доска перевёрнута", () => {
    expect(show("b", "loss")).toEqual(["bK 3,7 falls вправо", "wK 5,0 stands влево"]);
  });
  it("при ничьей оба кланяются друг другу", () => {
    expect(show("w", "draw")).toEqual(["bK 4,0 bows влево", "wK 2,7 bows вправо"]);
    expect(show("w", "draw", "4k3/8/8/8/8/8/8/4K3 w - - 0 1")).toEqual(["bK 4,0 bows влево", "wK 4,7 bows влево"]);
  });
  it("без короля доска не ломается", () => {
    expect(show("w", "win", "8/8/8/8/8/8/P7/K7 w - - 0 1")).toEqual(["wK 0,7 stands вправо"]);
  });
});
