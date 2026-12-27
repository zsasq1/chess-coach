import { Chess } from "chess.js";
import { expect, it } from "vitest";
import { canMate, charge, elo, ending, ownMoves } from "@/server/src/rules";

it("за ход списывается время игрока, а задержка сети до секунды прощается", () => {
  expect(charge(5000, 4800)).toBe(4800);
  // Сайт сказал слишком мало: прощается только секунда.
  expect(charge(5000, 0)).toBe(4000);
  expect(charge(700, 0)).toBe(0);
  // Больше прошедшего не спишется, меньше нуля — тоже.
  expect(charge(700, 9000)).toBe(700);
  expect(charge(700, -500)).toBe(0);
  expect(charge(-20, 100)).toBe(0);
});

it("рейтинг Эло: первые 20 партий меняют его вдвое быстрее", () => {
  expect(elo(800, 800, 1, 0)).toBe(820);
  expect(elo(800, 800, 0, 19)).toBe(780);
  expect(elo(800, 800, 1, 20)).toBe(810);
  expect(elo(800, 800, 0.5, 5)).toBe(800);
  expect(elo(800, 1200, 1, 0)).toBe(836);
  expect(elo(800, 1200, 0.5, 0)).toBe(816);
  expect(elo(1200, 800, 1, 0)).toBe(1204);
  expect(elo(105, 100, 0, 0)).toBe(100);
});

it("окончания на доске", () => {
  const at = (fen: string) => ending(new Chess(fen));
  expect(at("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3")).toBe("mate");
  expect(at("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")).toBe("stalemate");
  expect(at("7k/8/6K1/8/8/8/8/6N1 b - - 0 1")).toBe("material");
  expect(at("7k/8/6K1/8/8/8/8/6R1 b - - 100 90")).toBe("fifty");
  // Мат на сотом полуходе — всё равно мат.
  expect(at("6Rk/8/7K/8/8/8/8/6R1 b - - 100 90")).toBe("mate");
  expect(at("7k/8/6K1/8/8/8/8/6R1 b - - 99 90")).toBe(null);
});

it("чем можно поставить мат, когда у соперника вышло время", () => {
  const white = (fen: string) => canMate(new Chess(fen), "w");
  expect(white("4k3/8/8/8/8/8/8/4K3 w - - 0 1")).toBe(false);
  expect(white("4k3/8/8/8/8/8/P7/4K3 w - - 0 1")).toBe(true);
  expect(white("4k3/q7/8/8/8/8/8/R3K3 w - - 0 1")).toBe(true);
  expect(white("4k3/q7/8/8/8/8/8/N3K3 w - - 0 1")).toBe(false);
  expect(white("4k3/8/8/8/8/8/8/NN2K3 w - - 0 1")).toBe(false);
  expect(white("4k3/p7/8/8/8/8/8/NN2K3 w - - 0 1")).toBe(true);
  expect(white("4k3/8/8/8/8/8/8/NB2K3 w - - 0 1")).toBe(true);
  // Два слона: на полях разного цвета — мат, одного — нет.
  expect(white("4k3/8/8/8/8/8/8/BB2K3 w - - 0 1")).toBe(true);
  expect(white("4k3/8/8/8/8/8/8/B1B1K3 w - - 0 1")).toBe(false);
});

it("сколько своих ходов сделал каждый", () => {
  expect([0, 1, 2, 3].map((ply) => [ownMoves(ply, "w"), ownMoves(ply, "b")])).toEqual([[0, 0], [1, 0], [1, 1], [2, 1]]);
});
