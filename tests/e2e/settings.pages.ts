import { expect, test, type Page } from "@playwright/test";
import { bubble, move, myTurn, resign } from "./helpers";
import { expectStage, PHONES } from "./stage";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Настройки партии" });
const toggle = (page: Page, name: string) => page.getByRole("switch", { name });
const moves = (page: Page) => page.getByRole("list", { name: "Ходы партии" }).filter({ visible: true }).getByRole("button");

/** Как раскрашено поле. */
const PAINT = { red: "222, 62, 48", blue: "62, 112, 148", wrong: "216, 67, 47", dot: "17%" };
const painted = (page: Page, square: string, paint: keyof typeof PAINT, board = "play") =>
  expect.poll(() => page.locator(`#${board}-square-${square}`).innerHTML().then((html) => html.includes(PAINT[paint])), `${square} ${paint}`);

async function begin(page: Page): Promise<void> {
  await page.goto("./");
  await page.getByRole("button", { name: "Начать партию" }).click();
  await myTurn(page);
}

/** Останавливает движок: тренер ходит только после release, как бы медленно ни шёл тест. */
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

/** Меняет настройки в окне и закрывает его. */
async function change(page: Page, names: string[], premove?: string): Promise<void> {
  await button(page, "Настройки партии").click();
  if (premove) {
    await sheet(page).getByRole("button", { name: /^Предварительный ход/ }).click();
    await sheet(page).getByText(premove, { exact: true }).last().click();
    await expect(sheet(page).getByRole("radio", { name: premove })).toBeChecked();
  }
  for (const name of names) await toggle(page, name).click();
  await button(page, "Закрыть").click();
  await expect(sheet(page)).toHaveCount(0);
  // Запись в базу браузера занимает миг, а тест уходит со страницы сразу.
  await page.waitForTimeout(300);
}

async function seed(page: Page, store: "games" | "puzzles", record: object): Promise<void> {
  await page.goto("./games/");
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  await page.evaluate(async ({ store, record }) => {
    // Базу создаёт сам сайт: открытая раньше него, она осталась бы пустой.
    while (!(await indexedDB.databases()).some(({ name }) => name === "chess-coach")) await new Promise((done) => setTimeout(done, 50));
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction(store, "readwrite");
    saving.objectStore(store).put(record);
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, { store, record });
}

/** Незаконченная партия: тренер только что пошёл королём, ход ученика. */
const seedGame = (page: Page, startFen: string, uci: string, fenAfter: string) =>
  seed(page, "games", {
    id: "seeded", playerColor: "w", level: 2000, startFen, outcome: null, reason: null, opening: null, accuracy: null, summary: null, chat: [],
    moves: [{ uci, san: "Kg8", by: "coach", fen: fenAfter, white: 0.5, score: "0.0" }], updatedAt: new Date().toISOString(),
  });

test("окно настроек: строки, пояснения, выбор и сохранение", async ({ page, browserName }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await button(page, "Настройки партии").click();
  await expect(sheet(page).getByRole("switch")).toHaveCount(11);
  const heights = await sheet(page).getByRole("switch").evaluateAll((all) => all.map((node) => node.parentElement!.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(56);

  // Вопрос раскрывает пояснение, но не трогает переключатель.
  const help = sheet(page).getByText("Пешка на последнем поле сразу станет ферзём");
  await expect(help).not.toBeInViewport();
  await sheet(page).getByRole("button", { name: "Что такое «Превращаться в ферзя»?" }).click();
  await expect(help).toBeInViewport({ ratio: 1 });
  await expect(toggle(page, "Превращаться в ферзя")).not.toBeChecked();

  // На айфоне вибрации для сайтов нет, и это сказано прямо.
  const note = sheet(page).getByText("На айфоне сайты не могут включать вибрацию");
  if (browserName === "webkit") {
    await expect(note).toBeVisible();
    await expect(toggle(page, "Виброотклик")).toBeDisabled();
    await expect(toggle(page, "Виброотклик")).not.toBeChecked();
  } else {
    await expect(note).toHaveCount(0);
    await expect(toggle(page, "Виброотклик")).toBeChecked();
  }

  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page, "Настройки партии")).toBeFocused();
  await change(page, ["Скрыть уровень тренера во время партии", "Стрелки"], "Один");
  await button(page, "Настройки партии").click();
  await sheet(page).getByRole("link", { name: "Все настройки" }).click();
  await expect(page).toHaveURL(/\/settings\/$/);
  await expect(sheet(page)).toHaveCount(0);

  // Тот же список в разделе «Настройки», и всё осталось после перезагрузки.
  await page.reload();
  await expect(toggle(page, "Скрыть уровень тренера")).toBeChecked();
  await expect(toggle(page, "Стрелки")).not.toBeChecked();
  await expect(toggle(page, "Подтверждать каждый ход")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Предварительный ход: Один" })).toBeVisible();
});

test("допустимые ходы, последний ход, ускорение и уровень действуют на доске", async ({ page }) => {
  /** Сколько длится движение фигур: библиотека пишет это в стиль на время хода. */
  const durations = () =>
    page.evaluate(() => {
      const seen = ((window as never as { seen: Set<string> }).seen = new Set());
      new MutationObserver((changes) => {
        for (const { target } of changes) for (const [, ms] of ((target as HTMLElement).getAttribute("style") ?? "").matchAll(/transform (\S+?)(?:ms|s)/g)) seen.add(ms);
      }).observe(document.querySelector("[data-testid=board]")!, { subtree: true, attributes: true, attributeFilter: ["style"] });
    });
  const seen = () => page.evaluate(() => [...(window as never as { seen: Set<string> }).seen]);

  await begin(page);
  await expect(page.getByText("(700)")).toBeVisible();
  await durations();
  await page.locator("#play-square-e2").click();
  await painted(page, "e4", "dot").toBe(true);
  await page.locator("#play-square-e4").click();
  await painted(page, "e4", "blue").toBe(true);
  await myTurn(page);
  expect(await seen()).toEqual([expect.stringMatching(/^(180|0\.18)$/)]);

  await change(page, ["Показывать допустимые ходы", "Подсветка последнего хода", "Ускоренная анимация", "Скрыть уровень тренера во время партии"]);
  await page.reload();
  await myTurn(page);
  await expect(page.getByText("(700)")).toHaveCount(0);
  await durations();
  await page.locator("#play-square-d2").click();
  await page.waitForTimeout(200);
  await painted(page, "d3", "dot").toBe(false);
  await page.locator("#play-square-d3").click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /3P4/);
  await painted(page, "d3", "blue").toBe(false);
  await myTurn(page);
  expect(await seen()).toEqual([expect.stringMatching(/^(90|0\.09)$/)]);
  // После партии уровень снова виден.
  await resign(page);
  await expect(page.getByText("(700)")).toBeVisible();

  // Неверный ход остаётся красным, даже если подсветка выключена.
  await page.goto("./openings/italian/");
  await move(page, "a2", "a3", "opening");
  await painted(page, "a3", "wrong", "opening").toBe(true);
});

test("ход заранее: выполняется, отменяется, один или несколько", async ({ page }) => {
  await begin(page);
  // Тренер отвечает по команде, иначе быстрый ответ исполнит ход раньше, чем тест его отменит.
  const release = await holdEngine(page);
  await move(page, "e2", "e4");
  await move(page, "g1", "f3");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/5N2\/.* b /);
  await painted(page, "g1", "red").toBe(true);
  await painted(page, "f3", "red").toBe(true);
  // Нажатие на пустое поле возвращает фигуру.
  await page.locator("#play-square-a4").click();
  await painted(page, "g1", "red").toBe(false);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /RNBQKBNR b /);

  // Пока конь едет обратно, нажатие по нему пропадает: ждём, как ждал бы человек.
  await page.waitForTimeout(400);
  // Цепочка: конь, слон и рокировка. Каждый ход делается сразу после ответа тренера.
  await move(page, "g1", "f3");
  await move(page, "f1", "e2");
  await move(page, "e1", "g1");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /RNBQ1RK1 b /);
  await release();
  await expect.poll(() => moves(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  await expect(moves(page).nth(2)).toContainText("f3");
  await expect(bubble(page), "разбор первого хода не потерялся").toContainText(/Мой ответ: /);
  await expect(bubble(page).getByRole("status"), "и не завис").toHaveCount(0);
});

test("ход заранее: «Один» заменяет прежний, «Нет» не даёт ходить", async ({ page }) => {
  await begin(page);
  await change(page, [], "Один");
  const release = await holdEngine(page);
  await move(page, "e2", "e4");
  await move(page, "g1", "f3");
  await move(page, "b1", "c3");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/2N5\/PPPP1PPP\/R1BQKBNR b /);
  await painted(page, "g1", "red").toBe(false);
  // Пока фигура едет, нажатие по ней пропадает: ждём, как ждал бы человек.
  await page.waitForTimeout(400);
  await page.locator("#play-square-c3").click();
  await painted(page, "c3", "red").toBe(false);
  await release();
  await myTurn(page);
  await expect(moves(page)).toHaveCount(2);

  await change(page, [], "Нет");
  await move(page, "d2", "d3");
  await move(page, "h2", "h3");
  await painted(page, "h3", "red").toBe(false);
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /7P/);
});

test("ход заранее сбрасывается, если уже невозможен, и пешка в нём становится ферзём", async ({ page }) => {
  // Конь сможет взять на d4, только если ферзь побьёт там пешку. Сильный тренер так не сделает.
  await seedGame(page, "3q3k/p4ppp/8/8/3P4/5N2/PP3PPP/6K1 b - - 0 20", "h8g8", "3q2k1/p4ppp/8/8/3P4/5N2/PP3PPP/6K1 w - - 1 21");
  await page.goto("./");
  await myTurn(page);
  await move(page, "h2", "h3");
  await move(page, "f3", "d4");
  await painted(page, "d4", "red").toBe(true);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /3N4/);
  await expect.poll(() => moves(page).count()).toBe(3);
  await painted(page, "d4", "red").toBe(false);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /5N1P/);

  await seedGame(page, "8/P5pp/7k/8/8/8/8/K7 b - - 0 40", "h6g5", "8/P5pp/8/6k1/8/8/8/K7 w - - 1 41");
  await page.goto("./");
  await myTurn(page);
  await move(page, "a1", "a2");
  await move(page, "a7", "a8");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^Q7/);
});

test("превращение: в партии сразу ферзь, а в задаче на коня вопрос остаётся", async ({ page }) => {
  await seedGame(page, "8/P5pp/7k/8/8/8/8/K7 b - - 0 40", "h6g5", "8/P5pp/8/6k1/8/8/8/K7 w - - 1 41");
  await page.goto("./");
  await myTurn(page);
  const question = page.getByRole("dialog", { name: "Во что превратить пешку?" });
  await move(page, "a7", "a8");
  await expect(question).toBeVisible();
  await page.getByTestId("board").click({ position: { x: 5, y: 300 } });
  await expect(question).toHaveCount(0);
  await change(page, ["Превращаться в ферзя"]);
  await move(page, "a7", "a8");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^Q7/);

  const puzzle = { gameId: "seeded", fen: "8/5P1k/8/8/8/8/8/K7 w - - 0 1", accepted: [], played: "Ka2", note: "Пешка могла пройти.", stage: 0, dueAt: "2020-01-01T00:00:00.000Z" };
  await seed(page, "puzzles", { ...puzzle, solution: ["f7f8n"] });
  await page.goto("./puzzles/?view=mistakes");
  await move(page, "f7", "f8", "puzzle");
  await question.getByRole("button", { name: "конь" }).click();
  await expect(bubble(page)).toContainText("Верно!");
});

test("подтверждение: до кнопки тренер ничего не знает", async ({ page }) => {
  await begin(page);
  await change(page, ["Подтверждать каждый ход"]);
  await move(page, "e2", "e4");
  await expect(button(page, "Подтвердить")).toBeVisible();
  await expect(button(page, "Подсказка")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.getByText("Ходы появятся здесь.").filter({ visible: true })).toBeVisible();
  await button(page, "Отменить").click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /PPPPPPPP\/RNBQKBNR w /);
  await move(page, "d2", "d4");
  await button(page, "Подтвердить").click();
  // Ход заранее после ответа тренера тоже ждёт кнопку.
  await move(page, "g1", "f3");
  await expect(button(page, "Подтвердить")).toBeVisible();
  await expect(moves(page)).toHaveCount(2);
  await button(page, "Подтвердить").click();
  await expect(moves(page).nth(2)).toContainText("f3");
  await myTurn(page);

  await page.waitForTimeout(400);
  await page.reload();
  await myTurn(page);
  await move(page, "h2", "h3");
  await expect(button(page, "Подтвердить")).toBeVisible();
});

test("виброотклик: толчок на ход ученика и тренера, а выключенный молчит", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "На айфоне вибрации нет");
  await page.addInitScript(() => {
    const calls: unknown[] = ((window as never as { buzzes: unknown[] }).buzzes = []);
    navigator.vibrate = (pattern) => Boolean(calls.push(pattern));
  });
  const count = () => page.evaluate(() => (window as never as { buzzes: unknown[] }).buzzes.length);
  await begin(page);
  await move(page, "e2", "e4");
  expect(await count()).toBe(1);
  await myTurn(page);
  expect(await count()).toBe(2);
  await change(page, ["Виброотклик"]);
  await move(page, "d2", "d3");
  await myTurn(page);
  expect(await count()).toBe(2);
});

for (const { width, height, control } of PHONES) {
  test(`шестерёнка и подтверждение не сдвигают доску, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await begin(page);
    const board = await expectStage(page, control, "начало партии");
    const gear = (await button(page, "Настройки партии").boundingBox())!;
    expect([gear.width, gear.height]).toEqual([44, 44]);
    expect(gear.x + gear.width).toBeLessThanOrEqual(width);
    await change(page, ["Подтверждать каждый ход"]);
    await move(page, "e2", "e4");
    await expect(button(page, "Подтвердить")).toBeVisible();
    expect(await expectStage(page, control, "подтверждение")).toEqual(board);
    await button(page, "Подтвердить").click();
    await move(page, "g1", "f3");
    expect(await expectStage(page, control, "ход заранее")).toEqual(board);
    await expect(button(page, "Подтвердить")).toBeVisible();
    expect(await expectStage(page, control, "ход заранее ждёт кнопку")).toEqual(board);
    // Лента ходов не заезжает под шестерёнку.
    const list = (await page.getByRole("list", { name: "Ходы партии" }).filter({ visible: true }).boundingBox())!;
    expect(list.x + list.width).toBeLessThanOrEqual(gear.x + 4);
  });
}
