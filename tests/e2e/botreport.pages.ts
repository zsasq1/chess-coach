import { expect, test, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { buildReport, stepOf } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { bubble, calm, move, settled } from "./helpers";
import { openReport, putGame, sample } from "./report";

const board = (page: Page) => page.getByTestId("board");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const rows = (page: Page) => page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("link") });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

const OPEN = { outcome: null, reason: null, accuracy: null, summary: null } as const;
const withBot = (name: "win" | "loss" | "long", bot = "gosha", level = 550): SavedGame => ({ ...sample(name), id: `${name}-${bot}`, bot, level });
const begun = (game: SavedGame, plies: number, id: string): SavedGame => ({ ...game, ...OPEN, id, moves: game.moves.slice(0, plies) });

/** Незаконченная партия белыми с Гошей: сейчас ход ученика. */
function played(startFen: string, sans: string[]): SavedGame {
  const chess = new Chess(startFen);
  const moves = sans.map((san) => {
    const { from, to, color, after } = chess.move(san);
    return { uci: from + to, san, fen: after, by: color === "w" ? ("player" as const) : ("coach" as const), white: 0.5, score: "0.0", cls: "good" as const, loss: 0.03 };
  });
  return { ...OPEN, id: "bot-now", playerColor: "w", level: 550, style: "greedy", bot: "gosha", startFen, moves, chat: [], opening: null };
}

test("список: соперник в каждой строке, продолжить можно по одной партии каждого вида", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 667 });
  // Последняя положенная — самая новая.
  for (const game of [
    begun(sample("win"), 5, "coach-old"), begun(withBot("win"), 5, "bot-old"),
    withBot("loss", "nobody", 900), withBot("long", "lev", 1800), sample("long"), withBot("win"),
    begun(sample("win"), 9, "coach-open"), begun(withBot("long"), 21, "bot-open"),
  ]) await putGame(page, game);
  await page.goto("./games/");
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).nth(0)).toContainText(/соперник Гоша \(550\)/);
  await expect(rows(page).nth(1)).toContainText("против уровня 700");
  await expect(rows(page).nth(2)).toContainText(/Победа.*соперник Гоша \(550\), 17.ходов/);
  await expect(rows(page).nth(2)).not.toContainText("уровня");
  await expect(rows(page).nth(3)).toContainText("против уровня 700");
  await expect(rows(page).nth(4)).toContainText("соперник Лев Аркадьевич (1800)");
  await expect(rows(page).nth(5)).toContainText("соперник Бот (900)");
  await expect(rows(page).getByTestId("bot-face")).toHaveCount(3);

  const links = await rows(page).getByRole("link").evaluateAll((list) => list.map((link) => link.getAttribute("href")!.replace("/chess-coach", "")));
  expect(links.slice(0, 2)).toEqual(["/bots/", "/"]);
  expect(links[2]).toContain("id=win-gosha");

  await settled(page);
  const faces = await rows(page).evaluateAll((list) => list.map((row) => {
    const { x, width, height } = row.querySelector("a > span")!.getBoundingClientRect();
    return [x, width, height, row.querySelector("a > span:nth-child(2)")!.getBoundingClientRect().x].map(Math.round);
  }));
  for (const face of faces) expect(face, "портреты одного размера и на одной вертикали").toEqual(faces[0]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  // Победы над ботами и над тренером не складываются.
  const stats = page.getByRole("region", { name: "Статистика" });
  await expect(stats).toContainText("Всего 4 партии");
  await expect(stats.getByRole("row", { name: "С тренером" }).getByRole("cell")).toHaveText(["1", "0", "0"]);
  await expect(stats.getByRole("row", { name: "С ботами" }).getByRole("cell")).toHaveText(["2", "0", "1"]);

  await rows(page).nth(0).getByRole("link").click();
  await expect(page).toHaveURL(/\/bots\/$/);
  await expect(board(page)).toBeVisible();
});

test("отчёт: в таблице бот, а разбор ведёт тренер", async ({ page }) => {
  const game = withBot("long");
  const report = buildReport(game);
  await openReport(page, game);
  await expect(page.getByText("Гоша", { exact: true })).toBeVisible();
  await expect(page.getByTestId("bot-face")).toHaveCount(1);
  await expect(page.getByTestId("coach-face")).toHaveCount(1);
  await expect(page.getByText("Виктор")).toHaveCount(0);
  await expect(bubble(page)).toHaveText(report.headline);
  await button(page, "Показать все виды ходов").click();
  for (const [cls, n] of Object.entries(report.counts.coach)) {
    await expect(page.getByRole("button", { name: `Гоша: ${CLASS_LABEL[cls as MoveClass].toLowerCase()}, ` })).toHaveText(String(n));
  }

  await button(page, "Смотреть отчёт").click();
  await expect(board(page)).toHaveAttribute("data-fen", game.moves[0].fen);
  const index = game.moves.findIndex((record, i) => record.by === "coach" && stepOf(game, report, i).text.includes("Соперник"));
  for (let i = 1; i <= index; i++) {
    await button(page, "Следующий ход").click();
    await expect(board(page)).toHaveAttribute("data-fen", game.moves[i].fen);
  }
  await expect(bubble(page)).toContainText(stepOf(game, report, index).text);
});

test("отчёт: длинное имя видно целиком, портреты на одной линии", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 667 });
  for (const [bot, name] of [["lev", "Лев Аркадьевич"], ["lida", "Бабушка Лида"]] as const) {
    await openReport(page, withBot("loss", bot));
    const label = page.getByText(name, { exact: true });
    await expect(label).toBeVisible();
    await settled(page);
    expect(await label.evaluate((node) => [node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight])).toEqual([0, 0]);
    const line = await label.evaluate((node) => [...node.closest(".grid")!.children].map((cell) => Math.round((cell.lastElementChild ?? cell).getBoundingClientRect().bottom)));
    // Подпись, ученик, пустая середина, бот. Последний ребёнок у победителя — слово для чтения вслух.
    expect(line[0]).toBe(line[1]);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  }
});

test("бота больше нет в списке: отчёт открывается", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await openReport(page, withBot("win", "nobody"));
  await expect(page.getByText("Бот", { exact: true })).toBeVisible();
  await expect(page.getByTestId("bot-face")).toHaveCount(0);
  await button(page, "Смотреть отчёт").click();
  await expect(board(page)).toBeVisible();
  expect(problems).toEqual([]);
});

test("партия с ботом до конца: зевок стал задачей, отчёт готов, новая партия — снова к ботам", async ({ page }) => {
  test.setTimeout(90_000);
  // Чёрные подставили ферзя на g5, но белые отдают своего на a6.
  await putGame(page, played("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R b KQkq - 3 3", ["Qg5"]));
  await page.goto("./bots/");
  await expect(board(page)).toHaveAttribute("data-fen", / w /);
  await expect(button(page, "Сдаться")).toBeVisible();
  await settled(page);
  await move(page, "e2", "a6");
  // Бот отвечает сам, без остановки на ошибке.
  await expect(board(page)).toHaveAttribute("data-fen", /^(?!.*Q5\/).* w /, { timeout: 30_000 });
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
  await calm(page);
  await page.getByRole("link", { name: "Разобрать партию" }).first().click();
  await expect(button(page, "Смотреть отчёт")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("Гоша", { exact: true })).toBeVisible();

  await button(page, "Новая партия").click();
  await expect(page).toHaveURL(/\/bots\/$/);
  await expect(page.getByRole("heading", { name: "Боты" })).toBeVisible();
  await expect(board(page), "законченная партия не открылась снова").toHaveCount(0);

  await page.goto("./puzzles/?view=mistakes");
  await expect(bubble(page)).toContainText("Найди ход сильнее. В партии был ход");
  // Соперником был бот: тренер не говорит «я могу забрать».
  await expect(bubble(page)).toContainText(/оперник/);
  await expect(bubble(page)).not.toContainText(/я могу/i);
  await expect(board(page)).toHaveAttribute("data-fen", /4p1q1\/4P3/);
});

test("партия с тренером в отчёте прежняя: Виктор в таблице, новая партия — с ним", async ({ page }) => {
  await openReport(page, sample("win"));
  await expect(page.getByText("Виктор", { exact: true })).toBeVisible();
  await expect(page.getByTestId("bot-face")).toHaveCount(0);
  await button(page, "Новая партия").click();
  await expect(page).toHaveURL(/\/chess-coach\/$/);
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
});

test("ИИ пишет итог партии с ботом: в запросе сказано, что играл бот", async ({ page }) => {
  const sent: string[] = [];
  await page.route("https://api.deepseek.com/**", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes("подведи итог")) sent.push(body);
    const content = JSON.stringify({ good: "Атака удалась.", mistake: "Ошибок почти не было.", practice: "Реши задачи на вилки." });
    await route.fulfill({ json: { id: "1", object: "chat.completion", data: [], choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] } });
  });
  await putGame(page, sample("win"));
  await page.evaluate(async () => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("values", "readwrite");
    saving.objectStore("values").put("sk-test", "deepseek-key");
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  });
  await openReport(page, withBot("win"));
  await expect(bubble(page)).toHaveText("Атака удалась.");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("играл партию против бота");
  expect(sent[0]).not.toContain("Ты сам играешь партию");
});
