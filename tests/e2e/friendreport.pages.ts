import { expect, test, type Page } from "@playwright/test";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { buildReport, stepOf } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { openTable } from "./friendtable";
import { bubble, gameEnd, settled } from "./helpers";
import { openReport, putGame, sample } from "./report";

const board = (page: Page) => page.getByTestId("board");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const rows = (page: Page) => page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("link") });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

const TAG = { id: "tag-0002", name: "KnightRun", myRating: 850, time: { base: 900, inc: 10 } };
/** Ник самой большой длины, да ещё и из широких букв. */
const LONG = { id: "wide-0003", name: "ШахматныйШторм16", myRating: 850, time: { base: 600, inc: 0 } };
const withFriend = (name: "win" | "loss" | "long", friend: SavedGame["friend"] = TAG, level = 1010): SavedGame => ({ ...sample(name), id: `${name}-friend`, friend, level });
/** Партия только что кончилась: ни один ход ещё не оценён. */
const raw = (game: SavedGame, plies: number): SavedGame => ({
  ...game, accuracy: null, summary: null, reason: "Сдача друга.",
  moves: game.moves.slice(0, plies).map(({ uci, san, by, fen }) => ({ uci, san, by, fen, white: 0.5, score: "0.0" })),
});
/** Партия так, как она лежит в браузере. */
const stored = (page: Page, id: string) =>
  page.evaluate(async (key) => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const reading = opening.result.transaction("games").objectStore("games").get(key);
    await new Promise((done) => (reading.onsuccess = done));
    opening.result.close();
    return reading.result;
  }, id) as Promise<SavedGame>;

test("список: друг виден по портрету, нику и рейтингу, а незаконченная партия с ним в список не попадает", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 667 });
  const open: SavedGame = { ...withFriend("long"), id: "friend-open", outcome: null, accuracy: null, moves: sample("long").moves.slice(0, 9) };
  for (const game of [sample("win"), { ...sample("long"), id: "bot-long", bot: "gosha", level: 550 }, withFriend("loss", LONG, 1240), withFriend("win"), open]) await putGame(page, game);
  await page.goto("./games/");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByText("Продолжить")).toHaveCount(0);
  await expect(rows(page).nth(0)).toContainText(/Победа.*соперник KnightRun \(1010\), 15.\+.10, 17.ходов/);
  await expect(rows(page).nth(0)).not.toContainText(/уровня|Бот/);
  await expect(rows(page).nth(1)).toContainText(/Поражение.*соперник ШахматныйШторм16 \(1240\), 10.минут/);
  await expect(rows(page).getByTestId("person-face")).toHaveCount(2);
  await expect(rows(page).getByTestId("bot-face")).toHaveCount(1);
  await settled(page);
  const faces = await rows(page).evaluateAll((list) => list.map((row) => {
    const { x, width, height } = row.querySelector("a > span")!.getBoundingClientRect();
    return [x, width, height].map(Math.round);
  }));
  for (const face of faces) expect(face, "портреты одного размера и на одной вертикали").toEqual(faces[0]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);

  const stats = page.getByRole("region", { name: "Статистика" });
  await expect(stats).toContainText("Всего 4 партии");
  for (const [name, counts] of [["С тренером", ["1", "0", "0"]], ["С ботами", ["1", "0", "0"]], ["С друзьями", ["1", "0", "1"]]] as const) {
    await expect(stats.getByRole("row", { name }).getByRole("cell")).toHaveText([...counts]);
  }

  // На самом узком телефоне слова шапки не слипаются, а подписи строк не переносятся.
  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 568 });
    const words = await stats.locator("th").evaluateAll((list) => list.map((th) => {
      const range = document.createRange();
      range.selectNodeContents(th);
      const { left, right } = range.getBoundingClientRect();
      return { left, right, lines: range.getClientRects().length };
    }));
    for (const { lines } of words) expect(lines).toBe(1);
    for (let i = 1; i < 3; i++) expect(words[i].left - words[i - 1].right).toBeGreaterThanOrEqual(6);
    expect(await stats.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  }

  await rows(page).nth(0).getByRole("link").click();
  await expect(button(page, "Смотреть отчёт")).toBeVisible();
  await expect(page).toHaveURL(/review\/\?id=win-friend/);
});

test("отчёт: в таблице друг, а разбор ведёт тренер", async ({ page }) => {
  const game = withFriend("long");
  const report = buildReport(game);
  await openReport(page, game);
  await expect(page.getByText("KnightRun", { exact: true })).toBeVisible();
  await expect(page.getByTestId("person-face")).toHaveCount(1);
  await expect(page.getByTestId("coach-face")).toHaveCount(1);
  await expect(page.getByText("Виктор")).toHaveCount(0);
  await expect(bubble(page)).toHaveText(report.headline);
  // Обе стороны с точностью и рейтингом.
  for (const side of ["player", "coach"] as const) {
    await expect(page.getByText(report.accuracy[side]!.toFixed(1), { exact: true }).first()).toBeVisible();
    await expect(page.getByText(String(report.rating[side]), { exact: true }).first()).toBeVisible();
  }
  await button(page, "Показать все виды ходов").click();
  for (const [cls, n] of Object.entries(report.counts.coach)) {
    await expect(page.getByRole("button", { name: `KnightRun: ${CLASS_LABEL[cls as MoveClass].toLowerCase()}, ` })).toHaveText(String(n));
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

test("отчёт: самый длинный ник виден целиком и таблицу не ломает", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 568 });
  await openReport(page, withFriend("loss", LONG, 1240));
  const label = page.getByText(LONG.name, { exact: true });
  await expect(label).toBeVisible();
  await settled(page);
  expect(await label.evaluate((node) => [node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight])).toEqual([0, 0]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test("новая партия после друга ведёт к друзьям", async ({ page }) => {
  await openReport(page, withFriend("win"));
  await button(page, "Новая партия").click();
  await expect(page).toHaveURL(/\/friends\/?$/);
});

test("ходы ещё не оценены: отчёт досчитывается, партия сохраняется целиком, и во второй раз ждать нечего", async ({ page }) => {
  test.setTimeout(90_000);
  const game = raw(withFriend("win"), 24);
  await openReport(page, game);
  await expect(button(page, "Смотреть отчёт")).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await stored(page, game.id)).accuracy).not.toBeNull();
  const saved = await stored(page, game.id);
  expect(saved).toMatchObject({ friend: TAG, level: 1010, outcome: "win", reason: "Сдача друга." });
  expect(saved.moves.every(({ cls }) => cls)).toBe(true);
  expect(saved.accuracy).toBe(buildReport(saved).accuracy.player);

  await page.reload();
  await expect(button(page, "Смотреть отчёт")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await page.goto("./games/");
  await expect(rows(page).nth(0)).toContainText(`${Math.round(saved.accuracy!)}%`);
});

test("ИИ пишет итог партии с другом: имени друга он не знает, а партия остаётся партией с другом", async ({ page }) => {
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
  await openReport(page, withFriend("win"));
  await expect(bubble(page)).toHaveText("Атака удалась.");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("играл партию с другом");
  expect(sent[0]).not.toMatch(/KnightRun|Ты сам играешь партию|против бота/);
  await expect.poll(async () => (await stored(page, "win-friend")).summary?.good).toBe("Атака удалась.");
  expect(await stored(page, "win-friend")).toMatchObject({ friend: TAG, level: 1010 });
});

test("телефон закрыл базу браузера, пока сайт был в фоне: партия с другом всё равно сохраняется", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "закрыть базу снаружи умеет только Chromium");
  const table = await openTable(page, { moves: "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6".split(" ") });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(page.url()).origin, storageTypes: "indexeddb" });
  table.end("w", "resign");
  await (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(page.getByText("Точность", { exact: true }).locator("xpath=..")).toContainText(/\d/);
  expect((await stored(page, table.game!.id)).outcome).toBe("win");
});
