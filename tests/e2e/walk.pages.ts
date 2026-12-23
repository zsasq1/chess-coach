import { expect, test, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { CLASS_LABEL } from "@/lib/engine/classify";
import { buildReport, stepOf } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { bubble, fen, move } from "./helpers";
import { openReport, sample } from "./report";
import { expectStage, PHONES } from "./stage";

const STRIP = "[data-testid=moves]";
const board = (page: Page) => page.getByTestId("board");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const current = (page: Page) => page.getByRole("list", { name: "Ходы партии" }).locator("[aria-current]");
/** Значок оценки на поле хода. Фигур среди картинок с подписью нет. */
const badge = (page: Page) => board(page).locator("svg[aria-label]");
const arrows = (page: Page) => page.getByTestId("arrows").locator("path");
const at = (page: Page, position: string) => expect(board(page)).toHaveAttribute("data-fen", position);
const stage = (page: Page, control: number, state: string) => expectStage(page, control, state, false, STRIP);

async function press(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/** Зевок ученика в образце long: 10… f6, лучше было Сe6. */
const long = sample("long");
const SLIP = long.moves.findIndex((move) => move.by === "player" && move.cls === "blunder");
const slipFen = long.moves[SLIP - 1].fen;

async function openSlip(page: Page): Promise<void> {
  await openReport(page, long, "moves");
  await at(page, long.moves[0].fen);
  await press(page, "ArrowRight", SLIP);
  await at(page, long.moves[SLIP].fen);
}

test.describe("телефон: размеры", () => {
  test.skip(({ isMobile }) => !isMobile, "только телефон");
  for (const { width, height, control } of PHONES) {
    test(`${width}×${height}: равные промежутки, доска стоит на месте на всех ходах`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await openReport(page, long, "moves");
      await at(page, long.moves[0].fen);
      await button(page, "Предыдущий ход").click();
      await at(page, DEFAULT_POSITION);
      const place = await stage(page, control, "начало");
      expect(place[2], "доска во всю ширину").toBe(width);
      const report = buildReport(long);
      for (const [index, record] of long.moves.entries()) {
        await page.keyboard.press("ArrowRight");
        await at(page, record.fen);
        await expect(bubble(page).getByRole("heading")).toHaveText(stepOf(long, report, index).title.replaceAll(" —", "\u00a0—"));
        expect(await stage(page, control, `ход ${index}`)).toEqual(place);
      }
      await expect(button(page, "Следующий ход")).toBeDisabled();
      // Текущий ход доехал до середины ленты.
      await expect
        .poll(() => current(page).evaluate((node) => {
          const [move, list] = [node, node.closest("ol")!].map((n) => n.getBoundingClientRect());
          return Math.abs(move.x + move.width / 2 - list.x - list.width / 2);
        }))
        .toBeLessThan(3);
    });

    test(`${width}×${height}: длинная реплика, вариант, повтор и анализ не двигают доску`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      const wordy: SavedGame = structuredClone(long);
      wordy.moves[SLIP].notes = ["После этого хода конь на c6 остаётся без защиты: я могу забрать его ферзём.", "Здесь можно было выиграть ферзя и сразу закончить партию."];
      await openReport(page, wordy, "moves");
      await at(page, long.moves[0].fen);
      await press(page, "ArrowRight", SLIP);
      await at(page, long.moves[SLIP].fen);
      const place = await stage(page, control, "длинная реплика");
      if (height > 800) expect(await bubble(page).evaluate((node) => node.scrollHeight - node.clientHeight), "видна целиком").toBeLessThanOrEqual(1);
      await button(page, "Лучший").click();
      expect(await stage(page, control, "вариант считается")).toEqual(place);
      await expect(button(page, "Повторить")).toBeVisible();
      expect(await stage(page, control, "вариант")).toEqual(place);
      await button(page, "К партии").click();
      await button(page, "Ещё раз").click();
      expect(await stage(page, control, "ещё раз")).toEqual(place);
      await button(page, "Анализ").click();
      await expect(page.getByRole("button", { name: /^Сделать ход/ })).toHaveCount(3);
      expect(await stage(page, control, "анализ"), "доска там же, где в разборе").toEqual(place);
      await page.getByRole("button", { name: /^Сделать ход/ }).first().click();
      await expect(page.getByRole("list", { name: "Мои ходы" })).toBeVisible();
      expect(await stage(page, control, "анализ, свой ход")).toEqual(place);
    });
  }
});

test("компьютер: всё на одном экране", async ({ page, isMobile }) => {
  test.skip(isMobile, "только компьютер");
  await openSlip(page);
  const look = async () => {
    const box = (await board(page).boundingBox())!;
    const panel = (await button(page, "Далее").boundingBox())!;
    expect(box.width).toBeGreaterThan(560);
    expect(panel.x).toBeGreaterThan(box.x + box.width);
    expect(panel.y + panel.height).toBeLessThanOrEqual(box.y + box.height);
    expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth])).toEqual([0, 0]);
    return box;
  };
  const place = await look();
  await expect(current(page)).toBeInViewport();
  await button(page, "Лучший").click();
  await expect(button(page, "Повторить")).toBeVisible();
  expect(await look()).toEqual(place);
});

test("«Смотреть отчёт» открывает ходы сразу, без запросов в сеть", async ({ page, context }) => {
  await openReport(page, sample("long"));
  const watch = page.getByRole("button", { name: "Смотреть отчёт" });
  await watch.waitFor();
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => scrollTo(0, 99999));
  const place = await page.evaluate(() => scrollY);

  await context.setOffline(true);
  await watch.click();
  await expect(page.getByTestId("moves")).toBeVisible({ timeout: 1500 });
  await expect(page.getByTestId("board").locator("[data-piece]").first()).toBeVisible({ timeout: 1500 });
  expect(await page.evaluate(() => scrollY), "новый экран начинается сверху").toBe(0);
  await expect(page).toHaveURL(/view=moves$/);

  await page.goBack();
  await expect(watch).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY), { message: "отчёт открыт на том же месте" }).toBe(place);
  await context.setOffline(false);
});

test("«Далее» проходит ключевые ходы и возвращает к отчёту", async ({ page }) => {
  const game = sample("win");
  const report = buildReport(game);
  await openReport(page, game);
  await button(page, "Смотреть отчёт").click();
  await at(page, game.moves[0].fen);
  for (const key of report.keys.filter((key) => key > 0)) {
    await button(page, "Далее").click();
    await at(page, game.moves[key].fen);
    const step = stepOf(game, report, key);
    await expect(bubble(page).getByRole("heading")).toHaveText(step.title.replaceAll(" —", "\u00a0—"));
    await expect(badge(page)).toHaveAccessibleName(CLASS_LABEL[game.moves[key].cls!]);
    await expect(button(page, "Навыки")).toBeVisible({ visible: step.skill !== null });
  }
  await button(page, "Готово").click();
  await expect(button(page, "Смотреть отчёт")).toBeVisible();
});

test("ходы листаются стрелками, клавишами и нажатием в ленте", async ({ page }) => {
  await openReport(page, long, "moves");
  await at(page, long.moves[0].fen);
  await button(page, "Следующий ход").click();
  await at(page, long.moves[1].fen);
  await press(page, "ArrowRight", 2);
  await at(page, long.moves[3].fen);
  await button(page, "Предыдущий ход").click();
  await at(page, long.moves[2].fen);
  await page.getByRole("list", { name: "Ходы партии" }).getByRole("button").nth(4).click();
  await at(page, long.moves[4].fen);
  await expect(current(page)).toHaveCount(1);
  await press(page, "ArrowLeft", 9);
  await at(page, DEFAULT_POSITION);
  await expect(button(page, "Предыдущий ход")).toBeDisabled();
  await expect(bubble(page)).toContainText("Начало партии");

  // Под открытым окном стрелки клавиатуры ходы не листают.
  await button(page, "Настройки партии").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await at(page, DEFAULT_POSITION);
});

test("«Показать» и «Лучший» проигрывают вариант и возвращают к партии", async ({ page }) => {
  await openSlip(page);
  await button(page, "Показать").click();
  await expect(page.getByText("Вариант", { exact: true })).toBeVisible();
  await expect(board(page)).not.toHaveAttribute("data-fen", long.moves[SLIP].fen);
  await expect(button(page, "Повторить")).toBeVisible();
  const end = await fen(page);
  await button(page, "Повторить").click();
  await at(page, long.moves[SLIP].fen);
  await expect(board(page), "тот же вариант ещё раз").toHaveAttribute("data-fen", end!);
  await button(page, "К партии").click();
  await at(page, long.moves[SLIP].fen);
  await expect(page.getByText("Вариант", { exact: true })).toHaveCount(0);

  await button(page, "Лучший").click();
  await at(page, slipFen);
  await expect(arrows(page)).toHaveCount(1);
  await expect(badge(page)).toHaveAccessibleName("Лучший ход");
  await expect(bubble(page)).toContainText("лучший ход");
  await expect(button(page, "Повторить")).toBeVisible();
  await expect(arrows(page)).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await at(page, long.moves[SLIP + 1].fen);

  // Ушли с хода раньше, чем движок ответил: вариант не появляется.
  await page.keyboard.press("ArrowLeft");
  await button(page, "Показать").click();
  await press(page, "ArrowLeft", 2);
  await page.waitForTimeout(1800);
  await at(page, long.moves[SLIP - 2].fen);
});

test("«Ещё раз»: неверный ход возвращается, верный засчитан", async ({ page }) => {
  await openSlip(page);
  await button(page, "Ещё раз").click();
  await at(page, slipFen);
  await expect(bubble(page)).toContainText("Найди ход сильнее");
  // Пока фигура едет, нажатие по ней пропадает: ждём, как ждал бы человек.
  await page.waitForTimeout(400);

  await move(page, "f7", "f6", "review");
  await expect(bubble(page)).toContainText("Так и было в партии");
  await at(page, slipFen);

  await move(page, "h7", "h6", "review");
  await expect(bubble(page)).toContainText("Не совсем");
  await at(page, slipFen);
  await expect(bubble(page), "объяснение остаётся").toContainText("Попробуй ещё раз");

  const best = new Chess(slipFen).move(long.moves[SLIP].best!);
  await move(page, best.from, best.to, "review");
  await expect(bubble(page)).toContainText("Верно, это лучший ход!");
  await expect(bubble(page)).toContainText("Оценка теперь");
  await at(page, best.after);
  await button(page, "К партии").click();
  await at(page, long.moves[SLIP].fen);

  await button(page, "Ещё раз").click();
  await button(page, "Лучший").click();
  await expect(badge(page)).toHaveAccessibleName("Лучший ход");
  await button(page, "Далее").click();
  await expect(board(page)).toHaveAttribute("data-fen", long.moves[buildReport(long).keys.find((key) => key > SLIP)!].fen);
});

test("анализ: ходы за обе стороны, лучшие ходы, лента, мат", async ({ page }) => {
  const game = sample("win");
  await openReport(page, game, "analysis");
  const lines = page.getByRole("button", { name: /^Сделать ход/ });
  const own = page.getByRole("list", { name: "Мои ходы" });
  const start = game.moves[0].fen;
  await at(page, start);
  await expect(lines).toHaveCount(3);
  await move(page, "e7", "e5", "analysis");
  await move(page, "f1", "c4", "analysis");
  await expect(own.getByRole("button")).toHaveText(["e5", "♝︎c4"]);
  await expect(lines.first()).toBeEnabled();
  await lines.first().click();
  await expect(own.getByRole("button")).toHaveCount(3);
  await button(page, "Ход назад").click();
  await page.keyboard.press("ArrowLeft");
  await expect(board(page)).toHaveAttribute("data-fen", /4p3\/4P3/);
  await expect(own.getByRole("button"), "отмена не стирает ходы").toHaveCount(3);

  // Новый ход вместо старого заменяет продолжение. Детский мат.
  await move(page, "f1", "c4", "analysis");
  await expect(own.getByRole("button"), "тот же ход").toHaveCount(3);
  await move(page, "b8", "c6", "analysis");
  await move(page, "d1", "h5", "analysis");
  await move(page, "g8", "f6", "analysis");
  await move(page, "h5", "f7", "analysis");
  await expect(page.getByText("Мат. Победа белых.")).toBeVisible();
  await expect(lines).toHaveCount(0);
  await expect(page.getByRole("meter")).toHaveText("мат");
  await expect(button(page, "Ход вперёд")).toBeDisabled();

  await expect(page.locator("#analysis-square-a1")).toBeVisible();
  const corner = async () => (await page.locator("#analysis-square-a1").boundingBox())!.y;
  const low = await corner();
  await button(page, "Перевернуть доску").click();
  await expect.poll(corner).toBeLessThan(low);
  await button(page, "Сначала").click();
  await at(page, start);
  await expect(lines).toHaveCount(3);
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Анализ" })).toHaveCount(0);
});

test("настройки: без шкалы, стрелок и значков", async ({ page }) => {
  await openSlip(page);
  await expect(page.getByRole("meter")).toBeVisible();
  await expect(badge(page)).toBeVisible();
  await page.goto("./settings/");
  for (const name of ["Шкала оценки", "Стрелки", "Значки ходов"]) await page.getByText(name, { exact: true }).click();
  await page.waitForTimeout(400);
  await openSlip(page);
  await expect(page.getByRole("meter")).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
  await button(page, "Лучший").click();
  await expect(button(page, "Повторить")).toBeVisible();
  await expect(arrows(page)).toHaveCount(0);
});
