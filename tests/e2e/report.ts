import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { SavedGame } from "@/lib/game/types";

/** Образцы партий делает scripts/build-report-game.mts. */
export const sample = (name: "win" | "loss" | "long"): SavedGame => JSON.parse(readFileSync(`tests/fixtures/report-${name}.json`, "utf8"));

/** Кладёт партию в браузер: сайт без сервера хранит их там. */
export async function putGame(page: Page, game: SavedGame): Promise<void> {
  await page.goto("./games/");
  await page.getByRole("heading", { name: "Партии", exact: true }).waitFor();
  await page.evaluate(async (saved) => {
    // Базу создаёт сам сайт: открытая раньше него, она осталась бы пустой.
    while (!(await indexedDB.databases()).some(({ name }) => name === "chess-coach")) await new Promise((done) => setTimeout(done, 50));
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("games", "readwrite");
    saving.objectStore("games").put({ ...saved, updatedAt: new Date().toISOString() });
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, game);
}

/** Кладёт законченную партию в браузер и открывает её отчёт. */
export async function openReport(page: Page, game: SavedGame, view?: "moves" | "analysis"): Promise<void> {
  await putGame(page, game);
  await page.goto(`./review/?id=${game.id}${view ? `&view=${view}` : ""}`);
}
