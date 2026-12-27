import { expect, test, type Page } from "@playwright/test";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { buildReport, type Side } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { gameEnd, move, myTurn, newGame, resign, settled } from "./helpers";
import { openReport, sample } from "./report";

const heading = (page: Page) => page.getByRole("heading", { name: "Отчёт о партии" });
/** Число в таблице: сколько раз сторона сделала ход с такой оценкой. */
const count = (page: Page, cls: MoveClass, side: Side) =>
  page.getByRole("button", { name: `${side === "player" ? "Ты" : "Виктор"}: ${CLASS_LABEL[cls].toLowerCase()}, ` });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** Кладёт в браузер готовые партии разных лет: для списка и статистики ходы не важны. */
async function seedGames(page: Page, accuracies: (number | null)[]): Promise<void> {
  await openReport(page, sample("win"));
  await expect(heading(page)).toBeVisible();
  await page.evaluate(async (list) => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("games", "readwrite");
    const games = saving.objectStore("games");
    games.clear();
    list.forEach((accuracy, i) =>
      games.put({
        id: `g${i}`, playerColor: "w", level: 700, startFen: "", moves: [{}, {}], chat: [], outcome: (["win", "loss", "win", "draw"] as const)[i % 4],
        reason: "Мат.", opening: null, accuracy, summary: null, updatedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
      }),
    );
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, accuracies);
}

for (const name of ["win", "loss", "long"] as const) {
  test(`отчёт показывает числа партии: ${name}`, async ({ page }) => {
    const game = sample(name);
    const report = buildReport(game);
    await openReport(page, game);
    await expect(heading(page)).toBeVisible();
    await expect(page.getByTestId("coach-bubble")).toHaveText(report.headline);
    for (const value of Object.values(report.accuracy)) await expect(page.getByText(value!.toFixed(1), { exact: true }).first()).toBeVisible();
    for (const value of Object.values(report.rating)) await expect(page.getByText(String(value), { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Навыки" })).toContainText(`+${report.skills.length}`);

    await page.getByRole("button", { name: "Показать все виды ходов" }).click();
    for (const side of ["player", "coach"] as const) {
      for (const [cls, n] of Object.entries(report.counts[side])) await expect(count(page, cls as MoveClass, side)).toHaveText(String(n));
    }
    await expect(page.getByText("Совет тренера")).toBeVisible();
  });
}

test("после отменённых ошибок рейтинг ниже, и под ним сказано почему", async ({ page }) => {
  const game = sample("long");
  const own = game.moves.flatMap((move, i) => (move.by === "player" && move.cls !== "book" ? [i] : [])).slice(0, 5);
  const retried = { ...game, moves: game.moves.map((move, i) => (own.includes(i) ? { ...move, first: { cls: "blunder" as const, loss: 0.35, white: 0.5 } } : move)) };
  const [was, now] = [buildReport(game).rating.player!, buildReport(retried).rating.player!];
  expect(now).toBeLessThan(was);
  await openReport(page, retried);
  await expect(page.getByText("с учётом отмен")).toBeVisible();
  await expect(page.getByText(String(now), { exact: true }).first()).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test("итог, который написал DeepSeek, стоит в облачке и в совете", async ({ page }) => {
  await openReport(page, { ...sample("win"), summary: { good: "Атака на короля удалась.", mistake: "Долго стоял ферзь.", practice: "Реши задачи на вилки." } });
  await expect(page.getByTestId("coach-bubble")).toHaveText("Атака на короля удалась.");
  await expect(page.getByText("Долго стоял ферзь.")).toBeVisible();
  await expect(page.getByText("Реши задачи на вилки.")).toBeVisible();
});

test("столбцы стоят по одной вертикали, вбок ничего не прокручивается, кнопка всегда на виду", async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 667 });
  await openReport(page, sample("long"));
  await page.getByRole("button", { name: "Показать все виды ходов" }).click();
  await expect(count(page, "good", "player")).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  const report = buildReport(sample("long"));
  const middle = async (text: string) => {
    const box = (await page.getByText(text, { exact: true }).first().boundingBox())!;
    return box.x + box.width / 2;
  };
  const columns = [await middle("Ты"), await middle(report.accuracy.player!.toFixed(1)), await middle(`+${report.skills.length}`)];
  for (const cls of ["best", "good", "blunder"] as const) {
    const box = (await count(page, cls, "player").boundingBox())!;
    columns.push(box.x + box.width / 2);
  }
  expect(Math.max(...columns) - Math.min(...columns), `середины ${columns}`).toBeLessThanOrEqual(1);

  const start = page.getByRole("button", { name: "Смотреть отчёт" });
  await expect(start).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Новая партия" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Новая партия" })).toBeInViewport({ ratio: 1 });
});

test("число открывает первый такой ход, назад — на то же место раскрытой таблицы", async ({ page }) => {
  const game = sample("long");
  await openReport(page, game);
  await page.getByRole("button", { name: "Показать все виды ходов" }).click();
  const good = count(page, "good", "player");
  await good.scrollIntoViewIfNeeded();
  await expect(good).toBeVisible();
  // Таблица раскрывается плавно: ждём, пока число встанет на место.
  await good.click({ trial: true });
  const scrolled = await page.evaluate(() => scrollY);
  await good.click();
  await expect(page).toHaveURL(/view=moves/);
  const first = game.moves.find((record) => record.by === "player" && record.cls === "good")!;
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", first.fen);
  await page.getByRole("button", { name: "Назад", exact: true }).first().click();
  await expect(page).not.toHaveURL(/view=/);
  await expect(good).toBeInViewport();
  expect(Math.abs((await page.evaluate(() => scrollY)) - scrolled)).toBeLessThanOrEqual(2);

  await page.getByRole("button", { name: "Смотреть отчёт" }).click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", game.moves[0].fen);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible();
});

test("график: точки внутри, ход под указателем, клавиатура и переход к разбору", async ({ page, isMobile }) => {
  const game = sample("win");
  const { keys } = buildReport(game);
  await openReport(page, game);
  const graph = page.getByTestId("graph");
  await expect(graph).toBeVisible();
  await settled(page);
  const dots = page.getByTestId("graph-dot");
  await expect(dots).toHaveCount(keys.length);
  const inside = () =>
    graph.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return [...node.querySelectorAll("[data-testid=graph-dot]")].every((dot) => {
        const { left, right, top, bottom } = dot.getBoundingClientRect();
        return left >= box.left && right <= box.right && top >= box.top && bottom <= box.bottom;
      });
    });
  await expect.poll(inside).toBe(true);

  const tip = page.getByTestId("graph-tip");
  await graph.focus();
  await page.keyboard.press("End");
  await expect(graph).toHaveAttribute("aria-valuenow", String(game.moves.length));
  await expect(graph).toHaveAttribute("aria-valuetext", /^17\. /);
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(graph).toHaveAttribute("aria-valuenow", "2");
  await expect(tip).toContainText("1… ");
  await graph.blur();
  await expect(tip).toHaveCount(0);

  const dot = (await dots.nth(1).boundingBox())!;
  const [x, y] = [dot.x + dot.width / 2, dot.y + dot.height / 2];
  if (!isMobile) {
    for (const edge of [0, 1]) {
      const box = (await graph.boundingBox())!;
      await page.mouse.move(box.x + edge * (box.width - 1), box.y + 20);
      const shown = (await tip.boundingBox())!;
      expect(shown.x).toBeGreaterThanOrEqual(box.x);
      expect(shown.x + shown.width).toBeLessThanOrEqual(box.x + box.width);
    }
    await page.mouse.move(x, y);
    await expect(tip).toBeVisible();
    await page.mouse.click(x, y);
  } else {
    await page.touchscreen.tap(x, y);
  }
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", game.moves[keys[1]].fen);
});

test("навыки: очки за партию не удваиваются, карточка раскрывается, ход открывается, фокус возвращается", async ({ page }) => {
  const game = sample("win");
  const { skills } = buildReport(game);
  await openReport(page, game);
  const opener = page.getByRole("button", { name: "Навыки" });
  const sheet = page.getByRole("dialog", { name: "Навыки" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const marks = async () => (await sheet.locator("button[aria-expanded]").allInnerTexts()).map((text) => text.replace(/\s+/g, " "));
  await expect.poll(async () => (await marks()).join()).toMatch(/из|освоено/);
  const before = await marks();
  const points = before.reduce((sum, text) => sum + Number(/(\d+) из/.exec(text)?.[1] ?? 0), 0);
  expect(points, "каждый ход принёс одно очко").toBe(skills.length);

  const row = sheet.locator("button[aria-expanded]").first();
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.reload();
  await opener.click();
  await expect.poll(marks).toEqual(before);
  await sheet.getByRole("listitem").getByRole("button").first().click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", game.moves[skills[0].index].fen);
});

test("неоценённая партия: видно, как готовится отчёт, после перезагрузки он уже готов", async ({ page }) => {
  const game: SavedGame = sample("win");
  for (const record of game.moves) {
    if (record.by === "coach") for (const key of ["cls", "loss", "best"] as const) delete record[key];
  }
  await openReport(page, game);
  await expect(page.getByRole("progressbar", { name: "Отчёт готовится" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible({ timeout: 40_000 });
  // Запись в браузер идёт уже после показа отчёта.
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Отчёт готовится" })).toHaveCount(0);
  await expect(count(page, "best", "coach")).toBeVisible();
});

test("крестик ведёт к партиям, новая партия начинается с чистого экрана", async ({ page }) => {
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /PPPPPPPP/);
  await myTurn(page);
  await resign(page);
  await (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(heading(page)).toBeVisible();
  await page.getByRole("button", { name: "Новая партия" }).click();
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();

  await openReport(page, sample("loss"));
  await page.getByRole("link", { name: "Закрыть отчёт" }).click();
  await expect(page).toHaveURL(/\/games\/$/);
});

test("статистика над списком партий", async ({ page }) => {
  await seedGames(page, [70, 90]);
  await page.goto("./games/");
  const stats = page.getByRole("region", { name: "Статистика" });
  await expect(stats).toContainText("Всего 2 партии");
  await expect(stats).not.toContainText("Точность");

  await seedGames(page, [10, 10, 70, 90, 80, 80, 80, 80, 80, 80, 80, null, 60]);
  await page.goto("./games/");
  await expect(stats).toContainText("Всего 13 партий");
  await expect(stats).toContainText("78%");
  await expect(stats.getByRole("img")).toHaveAttribute("aria-label", /70%, 90%, .*80%, 60%$/);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});
