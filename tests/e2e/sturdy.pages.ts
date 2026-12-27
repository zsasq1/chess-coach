import { expect, test, type Locator, type Page } from "@playwright/test";
import type { SavedGame } from "@/lib/game/types";
import { bubble, closeEnd, fen, gameEnd, move, myTurn, newGame, undoButton } from "./helpers";
import { putGame, sample } from "./report";

/** Партия с ботом, в которой ход ученика белыми. */
const botGame = (startFen: string, last: SavedGame["moves"][number]): SavedGame => ({
  ...sample("win"), id: "sturdy", playerColor: "w", bot: "gosha", level: 550, style: "greedy", startFen, moves: [last],
  chat: [], outcome: null, reason: null, opening: null, accuracy: null, summary: null,
});
const START = botGame("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", {
  uci: "e7e5", san: "e5", by: "coach", fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", white: 0.5, score: "0.0",
});
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();

/** Два касания в одно место: второе попадает в то, что там окажется. */
async function twice(page: Page, target: Locator): Promise<void> {
  const { x, y, width, height } = (await target.boundingBox())!;
  for (const wait of [0, 150]) {
    await page.waitForTimeout(wait);
    await page.mouse.click(x + width / 2, y + height / 2);
  }
}

test("двойное касание не задевает кнопку, которая встала на то же место", async ({ page }) => {
  await putGame(page, START);
  await page.goto("./settings/");
  await page.getByRole("switch", { name: "Подтверждать каждый ход" }).click();
  await page.goto("./bots/");
  await myTurn(page);
  await move(page, "g1", "f3");
  await twice(page, button(page, "Подтвердить"));
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w .* 3$/);
  expect(await fen(page), "ход остался на доске").toContain("/5N2/");

  await button(page, "Сдаться").click();
  await twice(page, button(page, "Сдаться"));
  await closeEnd(page);
  await expect(page.getByRole("link", { name: "Разобрать партию" }).filter({ visible: true })).toBeVisible();
  await twice(page, button(page, "Новая партия"));
  await expect(page.getByRole("radio", { name: /Гоша/ }), "выбор соперника, а не сразу новая партия").toBeAttached();
  await expect(page.getByTestId("board")).toHaveCount(0);
});

test("ход не пропадает, если закрыть страницу сразу", async ({ page }) => {
  await putGame(page, START);
  await page.goto("./bots/");
  await myTurn(page);
  await move(page, "g1", "f3");
  await page.waitForTimeout(150);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toContain("/5N2/");
});

test("партия, где все ходы отменены, не остаётся в списке", async ({ page }) => {
  await page.goto("./bots/");
  await page.getByText("Белые", { exact: true }).click();
  await page.getByRole("button", { name: /^Играть/ }).click();
  await move(page, "e2", "e4");
  await myTurn(page);
  await undoButton(page).click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /PPPPPPPP\/RNBQKBNR w /);
  await page.waitForTimeout(300);
  await page.goto("./games/");
  await expect(page.getByText("Сыгранные партии с разбором появятся здесь.")).toBeVisible();
});

test("выбор фигуры для пешки закрывается вместе с партией", async ({ page }) => {
  await putGame(page, botGame("7k/P7/8/8/8/8/6PP/6K1 b - - 0 40", { uci: "h8h7", san: "Kh7", by: "coach", fen: "8/P6k/8/8/8/8/6PP/6K1 w - - 1 41", white: 0.99, score: "9.0" }));
  await page.goto("./bots/");
  await myTurn(page);
  // Без единого своего хода сдавать было бы нечего.
  await move(page, "g2", "g3");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w .* 42$/);
  await myTurn(page);
  await move(page, "a7", "a8");
  const choice = page.getByRole("dialog", { name: "Во что превратить пешку?" });
  await expect(choice).toBeVisible();
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
  await expect(button(page, "Новая партия")).toBeVisible();
  await expect(choice).toHaveCount(0);
});

/** Кусок сайта, в котором лежит доска: имя у него каждый раз другое, узнаём по содержимому. */
const isBoard = (code: string) => code.includes("Во что превратить пешку");

test("доска уже скачана на экране выбора: партия начнётся и без сети", async ({ page, context }) => {
  const board = page.waitForResponse(async (response) => response.url().includes("/chunks/") && isBoard(await response.text().catch(() => "")));
  await page.goto("./bots/");
  await board;
  await context.setOffline(true);
  await page.getByRole("button", { name: /^Играть/ }).click();
  await expect(page.getByTestId("board")).toBeVisible();
});

test("доска не скачалась: страница по-русски с кнопкой", async ({ page }) => {
  await page.route(/_next\/static\/chunks\/.*\.js/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await (isBoard(body) ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ response, body }));
  });
  await page.goto("./bots/");
  await page.getByRole("button", { name: /^Играть/ }).click();
  await expect(page.getByRole("heading", { name: "Страница не открылась" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Попробовать снова" })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("новая партия с тренером открывает свою доску, даже если прошлую листали", async ({ page }) => {
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await myTurn(page);
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: /^(Назад|Предыдущий ход)$/ }).filter({ visible: true }).click();
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
  await (await gameEnd(page)).getByRole("button", { name: "Новая партия" }).click();
  await newGame(page, "Чёрные");
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /PPPPPPPP\/RNBQKBNR w /);
  await myTurn(page, "b");
});

/** Партия с тренером после 1. e4 e5: ход ученика белыми. */
const COACH: SavedGame = {
  ...START, id: "sturdy-coach", bot: null, level: 700, style: "normal", startFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  moves: [
    { uci: "e2e4", san: "e4", by: "player", fen: START.startFen, white: 0.5, score: "0.0", cls: "book", loss: 0 },
    START.moves[0],
  ],
};
const boardFen = (page: Page) => expect(page.getByTestId("board"));

test("двойное касание под доской: кнопка на том же месте уже делает другое", async ({ page, isMobile }) => {
  test.skip(!isMobile, "на компьютере это разные кнопки на разных местах");
  await putGame(page, COACH);
  await page.goto("./");
  await myTurn(page);
  await move(page, "f1", "a6");
  await expect(button(page, "Играть дальше")).toBeVisible();
  await boardFen(page).toHaveAttribute("data-fen", / w /);
  await twice(page, button(page, "Отменить"));
  await boardFen(page).toHaveAttribute("data-fen", COACH.moves[1].fen);

  await move(page, "f1", "a6");
  await boardFen(page).toHaveAttribute("data-fen", / w .* 3$/);
  await twice(page, button(page, "Играть дальше"));
  await myTurn(page);
  await expect(button(page, "Сдаться"), "вопроса о сдаче нет").toHaveCount(1);
  await expect(button(page, "Подсказка")).toBeVisible();

  const now = (await fen(page))!;
  await button(page, "Предыдущий ход").click();
  await twice(page, button(page, "К партии"));
  await boardFen(page).toHaveAttribute("data-fen", now);
});

test("база дебютов не скачалась: партия идёт дальше", async ({ page }) => {
  let missing = 0;
  await page.route(/_next\/static\/chunks\/.*\.js/, async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const book = body.includes(`JSON.parse('{"names":{`);
    if (book) missing++;
    await (book ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ response, body }));
  });
  await putGame(page, COACH);
  await page.goto("./");
  await myTurn(page);
  await move(page, "g1", "f3");
  await boardFen(page).toHaveAttribute("data-fen", / w .* 3$/);
  await expect(bubble(page)).toContainText("Мой ответ");
  await expect(button(page, "Продолжить")).toHaveCount(0);
  expect(missing).toBeGreaterThan(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("ушли со страницы: тренер замолкает", async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const calls: string[] = ((window as unknown as { calls: string[] }).calls = []);
    const engine = { speaking: false, getVoices: () => [], speak: () => calls.push("speak"), cancel: () => calls.push("cancel") };
    Object.defineProperty(window, "speechSynthesis", { value: engine, configurable: true });
    window.SpeechSynthesisUtterance = class {} as never;
  });
  const calls = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls);
  await putGame(page, COACH);
  await page.goto("./");
  await myTurn(page);
  await move(page, "f1", "a6");
  await expect(async () => expect((await calls()).at(-1)).toBe("speak")).toPass();
  if (isMobile) await page.locator("#menu-button").filter({ visible: true }).click();
  await page.getByRole("link", { name: "Уроки" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/lessons/);
  await expect(async () => expect((await calls()).at(-1)).toBe("cancel")).toPass();
});

test("ответ на ошибку свёл партию вничью: об этом сказано, и дальше её можно только закончить", async ({ page }) => {
  // Последнюю ладью заберёт король.
  await putGame(page, { ...COACH, startFen: "8/8/8/8/R2k4/8/8/6K1 b - - 0 1", moves: [{ ...START.moves[0], uci: "d4d5", san: "Kd5", fen: "8/8/8/3k4/R7/8/8/6K1 w - - 1 2" }] });
  await page.goto("./");
  await myTurn(page);
  await move(page, "a4", "d4");
  await expect(bubble(page)).toContainText("Мой ответ: король бьёт на d4. Фигур для мата больше не хватает, а это сразу ничья.");
  await expect(button(page, "Играть дальше")).toHaveCount(0);
  await button(page, "Закончить").click();
  await expect(bubble(page)).toContainText(/ничья/i);
  await expect(page.getByRole("link", { name: "Разобрать партию" }).filter({ visible: true })).toBeVisible();
});

test("длинный разговор не растягивает страницу вниз", async ({ page, isMobile }) => {
  test.skip(isMobile, "на телефоне разговор открывается отдельно");
  const text = "Играем дальше. Конь выходит в игру. Мой ответ: пешка d5. Пешка борется за центр.";
  await page.setViewportSize({ width: 1280, height: 720 });
  await putGame(page, { ...COACH, chat: Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, from: "coach" as const, text, at: 2 })) });
  await page.goto("./");
  await myTurn(page);
  await expect(page.getByRole("log").getByText(text).last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
});
