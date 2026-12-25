import { expect, test, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { fen, move, myTurn, newGame, resign } from "./helpers";

const SETUP_TEXT = /Привет! Сыграем\?/;
const KEY = "coach-returning";

type Watch = { form: boolean; levels: string[] };
const watchState = (page: Page) => page.evaluate(() => (window as never as { firstScreen: Watch }).firstScreen);

/** С самого начала документа следит, была ли форма видимой и какие уровни показывались. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: Watch = ((window as never as { firstScreen: Watch }).firstScreen = { form: false, levels: [] });
    const check = () => {
      // Пока таблица стилей не готова, браузер ещё не рисует страницу: это не показ формы.
      let styled = false;
      for (const sheet of document.styleSheets) {
        try {
          if (sheet.cssRules.length > 0) styled = true;
        } catch {}
      }
      if (!styled) return;
      const start = [...document.querySelectorAll("button")].find((button) => button.textContent?.includes("Начать партию"));
      if (start && start.getClientRects().length > 0) log.form = true;
      const level = document.querySelector("output[for=level]");
      if (level && level.getClientRects().length > 0) {
        const text = level.textContent ?? "";
        if (!log.levels.includes(text)) log.levels.push(text);
      }
    };
    new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true });
    const frame = () => {
      check();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/** Задерживает чтение партий: экран дольше остаётся в «loading», и видно, как форма переживает этот переход. */
async function holdInit(page: Page, ms = 4000): Promise<void> {
  await page.addInitScript((delay) => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args: unknown[]) {
      const request = getAll.apply(this, args as never);
      let handler: ((this: IDBRequest, event: Event) => unknown) | null = null;
      return new Proxy(request, {
        get(target, prop) {
          if (prop === "onsuccess") return handler;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
        set(target, prop, value) {
          if (prop === "onsuccess") {
            handler = value as typeof handler;
            target.onsuccess = (event) => {
              setTimeout(() => {
                handler?.call(target, event);
                (window as never as { initReleased?: boolean }).initReleased = true;
              }, delay);
            };
            return true;
          }
          return Reflect.set(target, prop, value, target);
        },
      });
    };
  }, ms);
}

/** Переход по разделам: на компьютере ссылки слева, на телефоне меню. */
async function go(page: Page, name: string): Promise<void> {
  const side = page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name, exact: true });
  if (await side.isVisible()) await side.click();
  else {
    await page.getByRole("button", { name: "Разделы" }).click();
    await page.getByRole("dialog", { name: "Разделы" }).getByRole("link", { name, exact: true }).click();
  }
  await expect(page.getByRole("dialog", { name: "Разделы" })).toHaveCount(0);
}

/** Партия после 1. e4 e5: ход ученика, как после обычной партии. */
async function seedGame(page: Page): Promise<void> {
  const chess = new Chess();
  const e4 = chess.move("e4");
  const e5 = chess.move("e5");
  const moves = [
    { uci: "e2e4", san: "e4", by: "player", fen: e4.after, white: 0.5, score: "0.0", cls: "good", loss: 0.03 },
    { uci: "e7e5", san: "e5", by: "coach", fen: e5.after, white: 0.5, score: "0.0" },
  ];
  await page.evaluate(async (saved) => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("games", "readwrite");
    saving.objectStore("games").put({ ...saved, updatedAt: new Date().toISOString() });
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, {
    id: "seeded", playerColor: "w", level: 700, startFen: DEFAULT_POSITION, moves, outcome: null, reason: null, opening: null,
    accuracy: null, summary: null, chat: [],
  });
}

test.describe("без JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("новичок сразу видит форму новой партии, а облачко скрыто", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByText(SETUP_TEXT)).toBeVisible();
    await expect(page.getByText("Сила тренера")).toBeVisible();
    await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
    await expect(page.locator("[data-typing]")).toHaveCSS("display", "none");
    // Скрытое облачко «печатает» не попадает даже в дерево доступности.
    await expect(page.getByRole("status", { name: "Виктор думает" })).toHaveCount(0);
  });
});

test("незаконченная партия: форма не мелькает при перезагрузке, партия продолжается", async ({ page }) => {
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await myTurn(page);
  const position = await fen(page);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("1");

  await watch(page);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(position);
  expect((await watchState(page)).form, "форма новой партии не показывалась").toBe(false);
});

test("изменённый уровень переживает перезагрузку без скачка", async ({ page }) => {
  await page.goto("./");
  const level = page.locator("#level");
  await expect(level).toBeVisible();
  await level.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("output[for=level]")).toHaveText("800");
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("1");

  await watch(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await expect(page.locator("output[for=level]")).toHaveText("800");
  expect((await watchState(page)).levels).toEqual(["800"]);
});

test("цвет, выбранный во время загрузки, сохраняется, и партия начинается им", async ({ page }) => {
  await holdInit(page);
  await page.goto("./");
  const start = page.getByRole("button", { name: "Начать партию" });
  await expect(start).toBeVisible();
  await expect(page.locator(".setup-loading")).toHaveCount(1);

  await page.getByText("Чёрные", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Чёрные" })).toBeChecked();
  // Узел формы не должен пересоздаваться при переходе из загрузки в настройку.
  await page.evaluate(() => ((window as never as { form?: Element }).form = document.querySelector(".setup-loading")!));
  await expect(page.locator(".setup-loading")).toHaveCount(0);
  expect(await page.evaluate(() => (window as never as { form?: Element }).form === document.querySelector(".stage"))).toBe(true);
  await expect(page.getByRole("radio", { name: "Чёрные" })).toBeChecked();

  await start.click();
  await myTurn(page, "b");
});

test("сразу выбран случайный цвет, и выпадают оба", async ({ page }) => {
  for (const [chance, color] of [[0.2, "w"], [0.8, "b"]] as const) {
    await page.goto("./");
    await expect(page.getByRole("radio", { name: "Случайно" })).toBeChecked();
    await page.evaluate((value) => { Math.random = () => value; }, chance);
    await page.getByRole("button", { name: "Начать партию" }).click();
    await myTurn(page, color);
    const near = await page.getByTestId("board").evaluate((board) => {
      const top = (square: string) => board.querySelector(`#play-square-${square}`)!.getBoundingClientRect().top;
      return top("e1") > top("e8") ? "w" : "b";
    });
    expect(near, "свои фигуры снизу").toBe(color);
    // Партия белыми без ходов не сохраняется: на следующем круге снова экран новой партии.
  }
  await resign(page);
  await page.getByRole("button", { name: "Новая партия" }).filter({ visible: true }).click();
  await expect(page.getByRole("radio", { name: "Случайно" }), "и в следующей партии тоже").toBeChecked();
});

test("«Начать партию» во время загрузки запускает партию, и загрузка её не перетирает", async ({ page }) => {
  await holdInit(page);
  await page.goto("./");
  const start = page.getByRole("button", { name: "Начать партию" });
  await expect(start).toBeVisible();
  await expect(page.locator(".setup-loading")).toHaveCount(1);
  await newGame(page);
  await myTurn(page, "w");
  const position = await fen(page);

  await page.waitForFunction(() => (window as never as { initReleased?: boolean }).initReleased);
  await page.waitForTimeout(250);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position!);
  await expect(page.getByRole("button", { name: "Начать партию" })).toHaveCount(0);
});

test("старый игрок: только «coach-renamed» и партия в базе — форма не мелькает", async ({ page }) => {
  // Базу создаёт сам сайт, иначе открытая раньше него она осталась бы пустой.
  await page.goto("./settings/");
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("coach-renamed"))).toBe("1");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("coach-renamed", "1");
  });
  await seedGame(page);

  await watch(page);
  await page.goto("./");
  await myTurn(page);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /4p3\/4P3/);
  expect((await watchState(page)).form, "форма новой партии не показывалась").toBe(false);
});

test("переход из уроков в игру по меню с сохранённой партией не показывает форму", async ({ page }) => {
  await watch(page);
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await myTurn(page);
  const position = await fen(page);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("1");

  await page.goto("./lessons/");
  await expect(page.getByRole("heading", { name: "Уроки" })).toBeVisible();
  await go(page, "Играть");
  await myTurn(page);
  expect(await fen(page)).toBe(position);
  expect((await watchState(page)).form, "форма новой партии не показывалась").toBe(false);
});

test("на компьютере блоки формы разделены 32px и во время загрузки, и после", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Проверяем компьютерную раскладку");
  await page.setViewportSize({ width: 1280, height: 800 });
  await holdInit(page);
  await page.goto("./");
  const gap = () => page.locator(".stage.cascade").evaluate((node) => getComputedStyle(node).rowGap);
  await expect(page.locator(".setup-loading")).toHaveCount(1);
  expect(await gap()).toBe("32px");
  await expect(page.locator(".setup-loading")).toHaveCount(0);
  expect(await gap()).toBe("32px");
});

test("нет ошибок в консоли и предупреждений о гидратации", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));

  await page.goto("./");
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await page.goto("./lessons/");
  await expect(page.getByRole("heading", { name: "Уроки" })).toBeVisible();
  await go(page, "Играть");
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await page.goto("./settings/");
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
  expect(problems).toEqual([]);
});
