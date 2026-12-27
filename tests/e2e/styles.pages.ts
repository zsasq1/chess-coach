import { expect, test, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { COURSES } from "../../data/openings";
import { STYLE_WORDS } from "../../lib/game/styles";
import { bubble, closeEnd, fen, move, myTurn, newGame, resign, settled } from "./helpers";
import { expectStage, PHONES } from "./stage";

const start = (page: Page) => page.getByRole("button", { name: "Начать партию" });
const style = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
/** Знак характера рядом с именем тренера во время партии. */
const badge = (page: Page) => page.getByTitle(/^Характер: /);

async function choose(page: Page, name: string): Promise<void> {
  await page.getByRole("group", { name: "Характер" }).getByText(name, { exact: true }).click();
  await expect(style(page, name)).toBeChecked();
}

/** Партия в базе браузера, как её записала бы версия без характеров. */
async function seedOld(page: Page): Promise<void> {
  await page.goto("./games/");
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  const chess = new Chess();
  const moves = ["e4", "e5"].map((san, i) => {
    const { from, to, after } = chess.move(san);
    return { uci: from + to, san, by: i ? "coach" : "player", fen: after, white: 0.5, score: "0.0", cls: "good" };
  });
  await page.evaluate(async (game) => {
    while (!(await indexedDB.databases()).some(({ name }) => name === "chess-coach")) await new Promise((done) => setTimeout(done, 50));
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("games", "readwrite");
    saving.objectStore("games").put({ ...game, updatedAt: new Date().toISOString() });
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, { id: "old-game", playerColor: "w", level: 900, startFen: DEFAULT_POSITION, moves, chat: [], outcome: null, reason: null, opening: null, accuracy: null, summary: null });
}

/** Что лежит в базе браузера: уходить со страницы можно, только когда партия туда записалась. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const reading = opening.result.transaction("games").objectStore("games").getAll();
    await new Promise((done) => (reading.onsuccess = done));
    opening.result.close();
    return (reading.result as { style: string; outcome: string | null; moves: unknown[] }[]).map(({ style, outcome, moves }) => `${style} ${moves.length} ${outcome}`);
  });

test("выбор, первая реплика, перезагрузка и список партий", async ({ page }) => {
  await page.goto("./");
  await expect(style(page, "Обычный")).toBeChecked();
  await expect(page.getByText(STYLE_WORDS.normal.about)).toBeVisible();
  for (const { label, about } of [STYLE_WORDS.attack, STYLE_WORDS.gambit, STYLE_WORDS.greedy]) {
    await choose(page, label);
    await expect(page.getByText(about)).toBeVisible();
  }
  await newGame(page);
  await myTurn(page);
  await expect(bubble(page)).toHaveText(`${STYLE_WORDS.greedy.hello} Твой ход.`);
  await expect(badge(page)).toHaveText("Жадный");
  await move(page, "e2", "e4");
  await myTurn(page);
  await expect(bubble(page)).toContainText("Мой ответ");
  const position = await fen(page);
  await expect.poll(() => stored(page)).toEqual(["greedy 2 null"]);

  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(position);
  await expect(badge(page)).toHaveText("Жадный");
  await resign(page);
  await expect(badge(page)).toHaveText("Жадный");
  await expect.poll(() => stored(page)).toEqual(["greedy 2 loss"]);

  await page.goto("./games/");
  await expect(page.getByRole("listitem").filter({ hasText: "белыми против уровня 700 (жадный), 1 ход" })).toHaveCount(1);
  // Выбор запомнился для следующей партии.
  await page.goto("./");
  await expect(start(page)).toBeVisible();
  await expect(style(page, "Жадный")).toBeChecked();
});

test("если начинает тренер, реплика о характере стоит перед его первым ходом", async ({ page }) => {
  await page.goto("./");
  await choose(page, "Гамбитёр");
  await newGame(page, "Чёрные");
  await myTurn(page, "b");
  await expect(bubble(page)).toContainText(`${STYLE_WORDS.gambit.hello} Мой ход: пешка`);
});

test("обычный: слова прежние, знака и приписок нет", async ({ page }) => {
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await expect(bubble(page)).toHaveText("Начинаем! Думай сколько нужно, время не ограничено. Твой ход.");
  await expect(badge(page)).toHaveCount(0);
});

test("старая партия без характера продолжается как обычная", async ({ page }) => {
  await seedOld(page);
  await page.goto("./");
  await myTurn(page);
  await expect(page.getByText("(900)")).toBeVisible();
  await expect(badge(page)).toHaveCount(0);
  await page.goto("./games/");
  await expect(page.getByRole("listitem").filter({ hasText: "против уровня 900, 1 ход" })).toHaveCount(1);
});

test("характер скрытием уровня не прячется, и после перезагрузки другой характер не мелькает", async ({ page }) => {
  await page.goto("./");
  await choose(page, "Атакующий");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("coach-returning"))).toBe("1");
  await page.addInitScript(() => {
    const seen: string[] = ((window as never as { seen: string[] }).seen = []);
    const look = () => {
      const checked = document.querySelector<HTMLInputElement>("input[name=style]:checked");
      const label = checked?.closest("label");
      if (label && label.getClientRects().length > 0 && !seen.includes(label.innerText.trim())) seen.push(label.innerText.trim());
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(start(page)).toBeVisible();
  await expect(style(page, "Атакующий")).toBeChecked();
  expect(await page.evaluate(() => (window as never as { seen: string[] }).seen)).toEqual(["Атакующий"]);

  await page.getByRole("button", { name: "Настройки партии" }).filter({ visible: true }).click();
  await page.getByRole("switch", { name: "Скрыть уровень тренера во время партии" }).click();
  await page.getByRole("button", { name: "Закрыть" }).filter({ visible: true }).click();
  await newGame(page);
  await myTurn(page);
  await expect(page.getByText("(700)")).toHaveCount(0);
  await expect(badge(page)).toBeVisible();
});

test("партия с позиции из дебюта идёт с выбранным характером", async ({ page }) => {
  await page.goto("./");
  await choose(page, "Атакующий");
  await page.goto("./openings/italian/");
  const chess = new Chess();
  for (const { san } of COURSES[0].lines[0].moves) {
    const { from, to, color } = chess.move(san);
    if (color === "b") continue;
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
    await move(page, from, to, "opening");
  }
  await expect(bubble(page)).toContainText("Готово");
  await page.getByRole("button", { name: "Играть с этой позиции" }).click();
  await expect(page.locator("#play-square-b3 [data-piece=wB]")).toBeVisible();
  await expect(badge(page)).toHaveText("Атакующий");
  // В варианте последним пошёл ученик, поэтому первым ходит тренер.
  const words = STYLE_WORDS.attack.hello!;
  await expect(bubble(page)).toContainText(words);
  await myTurn(page);
});

/** Экран новой партии: блоки с равными промежутками, всё видно без прокрутки, нажимать удобно. */
async function expectSetup(page: Page, state: string, home = 0): Promise<void> {
  await settled(page);
  const seen = await page.locator(".stage").evaluate((stage) => {
    const box = stage.getBoundingClientRect();
    const blocks = [...stage.children].map((block) => block.getBoundingClientRect());
    const cards = [...stage.querySelectorAll("fieldset label")] as HTMLElement[];
    const button = stage.querySelector("button")!.getBoundingClientRect();
    const panel = stage.closest("section")!;
    return {
      gaps: blocks.map(({ top }, i) => top - (i ? blocks[i - 1].bottom : box.top)),
      last: button.bottom,
      low: [...cards.map((card) => card.offsetHeight), button.height].filter((height) => height < 44),
      cards: cards.length,
      cut: [...stage.querySelectorAll<HTMLElement>("fieldset label span")].filter((text) => text.scrollWidth > text.clientWidth + 1 || text.getBoundingClientRect().right > text.closest("label")!.getBoundingClientRect().right).map((text) => text.innerText),
      lines: [...stage.querySelectorAll<HTMLElement>("fieldset p")].map((text) => Math.round(text.offsetHeight / parseFloat(getComputedStyle(text).lineHeight))),
      scroll: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth, panel.scrollHeight - panel.clientHeight],
    };
  });
  expect(seen.cards, state).toBe(7);
  expect(seen.low, `${state}: ниже 44`).toEqual([]);
  expect(seen.cut, `${state}: подпись не помещается`).toEqual([]);
  expect(seen.lines, `${state}: пояснение в одну строку`).toEqual([1]);
  expect(seen.scroll, `${state}: прокрутка`).toEqual([0, 0, 0]);
  expect(seen.last, `${state}: кнопка над домашней полоской`).toBeLessThanOrEqual(page.viewportSize()!.height - home);
  const gaps = page.viewportSize()!.width < 992 ? seen.gaps : seen.gaps.slice(1);
  expect(Math.min(...gaps), `${state}: промежутки ${seen.gaps}`).toBeGreaterThanOrEqual(12);
  expect(Math.max(...gaps) - Math.min(...gaps), `${state}: промежутки ${seen.gaps}`).toBeLessThanOrEqual(1);
}

for (const { width, height } of [...PHONES, { width: 1280, height: 800 }, { width: 1280, height: 680 }]) {
  test(`экран новой партии помещается целиком, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await expect(start(page)).toBeVisible();
    await expectSetup(page, "обычный");
    const places = () => page.locator(".stage > *").evaluateAll((blocks) => blocks.map((block) => Math.round(block.getBoundingClientRect().top)));
    const before = await places();
    for (const { label } of Object.values(STYLE_WORDS)) {
      await choose(page, label);
      await expectSetup(page, label);
      expect(await places(), `${label}: ничего не прыгает`).toEqual(before);
    }
  });
}

test("экран новой партии с домашнего экрана iPhone", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop", "Края экрана умеет имитировать только Chrome");
  await page.setViewportSize({ width: 402, height: 874 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 62, topMax: 62, bottom: 34, bottomMax: 34 } });
  await page.goto("./");
  await expect(start(page)).toBeVisible();
  await expectSetup(page, "с домашнего экрана", 34);
});

for (const { width, height, control } of PHONES) {
  test(`партия с характером: строка с именем не переполняется, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await choose(page, "Атакующий");
    // Самый длинный уровень: четыре цифры.
    await page.locator("#level").focus();
    await page.keyboard.press("End");
    await newGame(page);
    await myTurn(page);
    await expect(page.getByText("(2000)")).toBeVisible();
    const fits = async (status: string) => {
      const row = badge(page).locator("..");
      await expect(row).toContainText(status);
      const seen = await row.evaluate((node) => ({ row: node.scrollWidth - node.clientWidth, name: node.children[0].scrollWidth - node.children[0].clientWidth, right: node.getBoundingClientRect().right }));
      expect(seen.row, status).toBeLessThanOrEqual(10);
      expect(seen.name, `${status}: имя не обрезано`).toBeLessThanOrEqual(0);
      expect(seen.right, status).toBeLessThanOrEqual(width - 15);
    };
    await fits("Твой ход");
    await expectStage(page, control, "первая реплика");
    await page.getByRole("button", { name: "Настройки партии" }).filter({ visible: true }).click();
    await page.getByRole("switch", { name: "Подтверждать каждый ход" }).click();
    await page.getByRole("button", { name: "Закрыть" }).filter({ visible: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await move(page, "e2", "e4");
    await fits("Подтверди");
    await expectStage(page, control, "подтверждение");
    await page.getByRole("button", { name: "Подтвердить", exact: true }).click();
    await myTurn(page);
    await resign(page);
    await closeEnd(page);
    await fits("Конец партии");
  });
}
