import { readdirSync, readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import type { LevelPuzzle } from "@/data/puzzles";
import { fen, move } from "./helpers";

const uciMove = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const PROMOTE: Record<string, string> = { q: "ферзь", r: "ладья", b: "слон", n: "конь" };

/** Все задачи по позиции, с которой начинает ученик. */
const byPosition = new Map<string, LevelPuzzle>();
for (const folder of ["data/puzzles", "data/lessons"]) {
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".json"))) {
    for (const puzzle of (JSON.parse(readFileSync(`${folder}/${file}`, "utf8")) as LevelPuzzle[][]).flat()) {
      const chess = new Chess(puzzle.fen);
      chess.move(uciMove(puzzle.moves.split(" ")[0]));
      byPosition.set(chess.fen(), puzzle);
    }
  }
}

/** Задача на доске. Ждёт, пока соперник сделает свой ход. */
export async function currentPuzzle(page: Page): Promise<LevelPuzzle> {
  await expect.poll(async () => byPosition.has((await fen(page))!)).toBe(true);
  return byPosition.get((await fen(page))!)!;
}

/** Решает задачу по файлу с данными. */
export async function solve(page: Page): Promise<LevelPuzzle> {
  const puzzle = await currentPuzzle(page);
  const chess = new Chess(puzzle.fen);
  const [setup, ...moves] = puzzle.moves.split(" ");
  chess.move(uciMove(setup));
  for (let i = 0; i < moves.length; i += 2) {
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", chess.fen());
    const { from, to, promotion } = uciMove(moves[i]);
    await move(page, from, to, "puzzle");
    if (promotion) await page.getByRole("button", { name: PROMOTE[promotion] }).click();
    chess.move(moves[i]);
    if (moves[i + 1]) chess.move(moves[i + 1]);
  }
  return puzzle;
}

/** Делает неверный ход. position — позиция задачи, если на доске сейчас другая. */
export async function mistake(page: Page, position?: string): Promise<void> {
  const puzzle = position ? byPosition.get(position)! : await currentPuzzle(page);
  const answer = puzzle.moves.split(" ")[1].slice(0, 4);
  const wrong = new Chess(position ?? (await fen(page))!)
    .moves({ verbose: true })
    .find(({ from, to, promotion, san }) => from + to !== answer && !promotion && !san.includes("#"))!;
  await move(page, wrong.from, wrong.to, "puzzle");
}
