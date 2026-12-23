import { Chess } from "chess.js";
import { expect, test } from "vitest";
import { capturedPieces } from "@/lib/chess/captured";

const after = (start: string | undefined, ...sans: string[]) => {
  const chess = new Chess(start);
  return capturedPieces([chess.fen(), ...sans.map((san) => (chess.move(san), chess.fen()))]);
};

test("съеденные фигуры: по порядку от пешек к ферзю, с перевесом", () => {
  expect(after(undefined)).toEqual({ lost: { w: [], b: [] }, ahead: 0 });
  expect(after(undefined, "e4", "d5", "exd5", "Qxd5", "Nc3", "Qxg2", "Bxg2")).toEqual({ lost: { w: ["p", "p"], b: ["p", "q"] }, ahead: 8 });
  // Взятие на проходе: фигура исчезает не с того поля, куда пошла пешка.
  expect(after(undefined, "e4", "a6", "e5", "d5", "exd6")).toEqual({ lost: { w: [], b: ["p"] }, ahead: 1 });
});

test("съеденные фигуры: превращение — не потеря, а перевес считается по доске", () => {
  const start = "1r5k/P7/8/8/8/8/8/K7 w - - 0 1";
  expect(after(start, "a8=Q")).toEqual({ lost: { w: [], b: [] }, ahead: 4 });
  expect(after(start, "axb8=N")).toEqual({ lost: { w: [], b: ["r"] }, ahead: 3 });
});
