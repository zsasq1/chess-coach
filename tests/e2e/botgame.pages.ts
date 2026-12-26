import { expect, test, type Page } from "@playwright/test";
import type { SavedGame } from "@/lib/game/types";
import { botOf } from "@/lib/bots";
import { bubble, fen, hidden, move, myTurn, newGame, settled, undoButton } from "./helpers";
import { putGame, sample } from "./report";
import { expectStage, PHONES } from "./stage";

const GOSHA = botOf("gosha")!;
const status = (page: Page) => page.getByTestId("rival-status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });

/** Партия с ботом, в которой ход ученика белыми. moves — что уже сыграно. */
const botGame = (startFen: string, moves: SavedGame["moves"], over: Partial<SavedGame> = {}): SavedGame => ({
  ...sample("win"), id: `bot-${moves.length}`, playerColor: "w", bot: GOSHA.id, level: GOSHA.rating, style: GOSHA.style, startFen, moves,
  chat: [{ id: "1", from: "coach", text: GOSHA.hello }], outcome: null, reason: null, opening: null, accuracy: null, summary: null, ...over,
});
const coachMove = (uci: string, san: string, fen: string) => ({ uci, san, by: "coach" as const, fen, white: 0.5, score: "0.0" });
/** Бот только что сходил, а ученик в этой партии ещё нет. */
const START = botGame("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", [
  coachMove("e7e5", "e5", "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"),
]);

async function open(page: Page, game = START): Promise<void> {
  await putGame(page, game);
  await page.goto("./bots/");
  await myTurn(page);
  await settled(page);
}
/** Останавливает движок: бот ходит только после release. */
async function holdEngine(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const waiting: (() => void)[] = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      waiting.push(() => send.apply(this, args as [unknown]));
    };
    Object.assign(window, {
      releaseEngine: () => {
        Worker.prototype.postMessage = send;
        waiting.forEach((run) => run());
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { releaseEngine(): void }).releaseEngine());
}
/** Переход по меню, без перезагрузки: партия остаётся в памяти. */
async function visit(page: Page, section: "Играть" | "Боты"): Promise<void> {
  const menu = page.locator("#menu-button");
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: section, exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(section === "Боты" ? "Партия с ботом" : "Партия с тренером");
}

test("партия с ботом: приветствие, ошибка без остановки, подсказка в два шага, отмена, сдача", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Партия с ботом Гоша");
  await expect(bubble(page)).toHaveText(GOSHA.hello);
  await expect(page.getByText(`(${GOSHA.rating})`)).toBeVisible();
  await expect(page.getByTestId("bot-face").filter({ visible: true }).first()).toBeVisible();
  // Ни разговора, ни звука, ни тренера.
  for (const name of ["Чат", "Спросить", /голос и сообщения/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  await expect(page.getByLabel("Вопрос тренеру")).toHaveCount(0);
  await expect(page.getByRole("log")).toHaveCount(0);
  await expect(page.getByTestId("coach-face")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/тренер|Виктор/i);

  // Слон под бой: тренер остановил бы партию, бот просто играет дальше.
  const before = await fen(page);
  const release = await holdEngine(page);
  await move(page, "f1", "a6");
  await expect(status(page)).toHaveText("Ходит Гоша");
  await expect(bubble(page)).toHaveCount(0);
  await release();
  await myTurn(page);
  await expect(status(page)).toHaveText("Твой ход");
  await expect(page.getByRole("button", { name: "Играть дальше" })).toHaveCount(0);
  await expect(page.locator(".badge-pop"), "значков оценки на доске нет").toHaveCount(0);
  await expect(page.getByRole("img", { name: "Зевок" })).toHaveCount(0);
  await expect(bubble(page)).toHaveCount(0);

  await undoButton(page).click();
  await myTurn(page);
  expect(await fen(page)).toBe(before);
  await expect(bubble(page)).toHaveCount(0);

  await button(page, "Подсказка").click();
  await expect(button(page, "Показать ход")).toBeVisible();
  const marked = () => page.locator("[id^=play-square-]").evaluateAll((all) => all.filter(({ innerHTML }) => innerHTML.includes("124, 192, 79")).length);
  const arrow = page.getByTestId("arrows").locator("> *");
  expect([await marked(), await arrow.count()], "сначала фигура").toEqual([1, 0]);
  await button(page, "Показать ход").click();
  await expect(arrow, "потом ход").toHaveCount(1);
  expect(await marked()).toBe(0);
  await expect(button(page, "Показать ход")).toBeVisible();
  await expect(bubble(page)).toHaveCount(0);

  // Без единого своего хода сдавать нечего: партии как не было.
  await move(page, "g1", "f3");
  await myTurn(page);
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
  await expect(bubble(page)).toHaveText(`Поражение. Партия закончилась сдачей.${GOSHA.won}`);
  await expect(page.getByRole("link", { name: "Разобрать партию" }).filter({ visible: true })).toHaveAttribute("href", /\/review\/?\?id=bot-1$/);
  await button(page, "Новая партия").click();
  await expect(page.getByRole("radio", { name: /Гоша/ }), "снова выбор соперника").toBeAttached();
  expect(problems).toEqual([]);
});

test("мат боту: итог, причина и его слова", async ({ page }) => {
  await open(page, botGame("7k/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", [coachMove("h8g8", "Kg8", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 1 2")]));
  await move(page, "a1", "a8");
  await expect(bubble(page)).toHaveText(`Победа. Мат.${GOSHA.lost}`);
});

test("счёт только с этим ботом", async ({ page }) => {
  const done = (id: string, bot: string | null, outcome: "win" | "loss") => putGame(page, { ...START, id, bot, outcome, reason: "Мат." });
  await done("one", "gosha", "win");
  await done("two", "sonya", "loss");
  await done("three", null, "loss");
  await done("four", "gosha", "win");
  await open(page);
  const score = page.locator("[title='Счёт всех партий']").filter({ visible: true });
  await expect(score.first()).toContainText(/Ты 2\.0 : 0\.0|0\.0/);
  if ((await score.count()) > 1) await expect(score.nth(1)).toContainText("2.0");
  await page.goto("./");
  await newGame(page);
  await expect(score.first()).toContainText(/Ты 0\.0 : 1\.0|1\.0/);
});

test("партии с тренером и с ботом не мешают друг другу, даже если уйти посреди хода", async ({ page }) => {
  await open(page);
  await move(page, "g1", "f3");
  // Бот ещё думает, а ученик уже у тренера.
  await visit(page, "Играть");
  await newGame(page);
  await myTurn(page);
  await expect(bubble(page)).toContainText("Начинаем!");
  await move(page, "d2", "d4");
  await visit(page, "Боты");
  await myTurn(page);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/4P3\/5N2\/PPPP1PPP\/RNBQKB1R w /);
  const bot = await fen(page);
  await expect(bubble(page)).toHaveCount(0);
  await visit(page, "Играть");
  await myTurn(page);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /3P4\/8\/PPP1PPPP\/RNBQKBNR w /);
  await expect(bubble(page)).toContainText("Мой ответ");
  const coach = await fen(page);

  await page.waitForTimeout(500);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(coach);
  await visit(page, "Боты");
  await myTurn(page);
  expect(await fen(page)).toBe(bot);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(bot);
  await expect(status(page)).toHaveText("Твой ход");

  // Перезагрузка посреди хода бота: он доигрывает его после открытия.
  await move(page, "b1", "c3");
  await page.waitForTimeout(100);
  await page.reload();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /(\/2N2N2\/|\/5N2\/).* w /);
});

for (const { width, height, control } of PHONES) {
  test(`с ботом доска не двигается, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const board = await expectStage(page, control, "приветствие");
    const face = () => page.getByTestId("bot-face").filter({ visible: true }).first().boundingBox();
    const portrait = await face();
    const release = await holdEngine(page);
    await move(page, "f1", "a6");
    await settled(page);
    expect(await expectStage(page, control, "ходит бот")).toEqual(board);
    expect(await face()).toEqual(portrait);
    await release();
    await myTurn(page);
    await settled(page);
    expect(await expectStage(page, control, "ход ученика")).toEqual(board);
    await button(page, "Подсказка").click();
    await expect(button(page, "Показать ход")).toBeVisible();
    expect(await expectStage(page, control, "подсказка")).toEqual(board);
    await button(page, "Сдаться").click();
    await button(page, "Сдаться").click();
    await expect(bubble(page)).toContainText(GOSHA.won);
    await settled(page);
    expect(await expectStage(page, control, "конец партии")).toEqual(board);
    // Длинный итог и слова бота видны без прокрутки.
    expect(await hidden(page)).toBe(0);
  });
}

test("самый узкий телефон: итог и слова бота видны целиком, «Разобрать партию» помещается в кнопку", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  // Самый длинный итог: пятьдесят ходов.
  const [lev, marina] = [botOf("lev")!, botOf("marina")!];
  const rook = coachMove("h1h2", "Rh2", "8/8/3k4/8/8/3K4/7r/R7 w - - 99 91");
  await open(page, { ...botGame("8/8/3k4/8/8/3K4/8/R6r b - - 98 90", [rook]), bot: lev.id });
  const board = await page.getByTestId("board").boundingBox();
  await move(page, "a1", "a5");
  await expect(bubble(page)).toHaveText(`Ничья. Пятьдесят ходов без взятий и ходов пешками.${lev.draw}`);
  await settled(page);
  expect(await hidden(page)).toBe(0);
  expect(await page.getByTestId("board").boundingBox(), "доска на месте").toEqual(board);
  for (const name of ["Новая партия", "Разобрать партию"]) {
    const gap = await page.getByText(name, { exact: true }).filter({ visible: true }).evaluate((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      const [own, box] = [text.getBoundingClientRect(), node.getBoundingClientRect()];
      return Math.min(own.left - box.left, box.right - own.right);
    });
    expect(gap, name).toBeGreaterThanOrEqual(6);
  }

  await button(page, "Новая партия").click();
  await open(page, { ...START, bot: marina.id });
  await move(page, "g1", "f3");
  await myTurn(page);
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
  await expect(bubble(page)).toContainText(marina.won);
  await settled(page);
  expect(await hidden(page)).toBe(0);
});

test("настройки в партии с ботом: только то, что в ней работает", async ({ page }) => {
  await open(page);
  await button(page, "Настройки партии").click();
  const sheet = page.getByRole("dialog", { name: "Настройки партии" });
  await expect(sheet.getByRole("switch")).toHaveCount(7);
  await expect(sheet).not.toContainText(/тренер/i);
  await sheet.getByRole("switch", { name: "Шкала оценки" }).click();
  await button(page, "Закрыть").click();
  await expect(page.getByRole("meter")).toHaveCount(0);
});

test("компьютер: справа ходы до самых кнопок, дыры на месте разговора нет", async ({ page, isMobile }) => {
  test.skip(isMobile, "На телефоне этой панели нет");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const aside = page.getByRole("complementary", { name: "Ходы", exact: true });
  await expect(aside.getByRole("button", { name: "Сдаться" })).toBeVisible();
  const rows = await aside.evaluate((node) => [...node.children].map((child) => child.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
  for (const [i, [top]] of rows.entries()) if (i) expect(top - rows[i - 1][1]).toBeLessThanOrEqual(14);
  const board = await page.getByTestId("board").boundingBox();
  await move(page, "g1", "f3");
  await myTurn(page);
  await expect(bubble(page)).toHaveCount(0);
  expect(await page.getByTestId("board").boundingBox()).toEqual(board);
});
