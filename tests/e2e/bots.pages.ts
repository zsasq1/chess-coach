import { expect, test, type Page } from "@playwright/test";
import { BOTS } from "../../lib/bots";
import { fen, move, settled } from "./helpers";
import { PHONES } from "./stage";

const play = (page: Page) => page.getByRole("button", { name: "Играть" });
const bot = (page: Page, name: string) => page.getByRole("radio", { name: new RegExp(`^${name}`) });
/** Верх экрана: выбранный соперник крупно. */
const chosen = (page: Page) => page.getByRole("region", { name: "Соперник" });

/** Раздел «Боты»: на компьютере ссылка слева, на телефоне в меню. */
async function openBots(page: Page): Promise<void> {
  const button = page.getByRole("button", { name: "Разделы" });
  if (await button.isVisible()) await button.click();
  await page.getByRole("link", { name: "Боты" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Боты" })).toBeVisible();
}

const savedGames = (page: Page) =>
  page.evaluate(async () => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const reading = opening.result.transaction("games").objectStore("games").getAll();
    await new Promise((done) => (reading.onsuccess = done));
    opening.result.close();
    return reading.result.map(({ bot, level, playerColor, moves }) => ({ bot, level, playerColor, moves: moves.length }));
  });

/** Следит, показывался ли выбор бота с самого открытия страницы. */
async function watchPicker(page: Page): Promise<() => Promise<boolean>> {
  await page.addInitScript(() => {
    const seen = window as never as { picker?: boolean };
    new MutationObserver(() => {
      if (document.querySelector("input[name=bot]")) seen.picker = true;
    }).observe(document, { subtree: true, childList: true });
  });
  return () => page.evaluate(() => (window as never as { picker?: boolean }).picker === true);
}

/** Чтение партий из браузера: задержать или сломать, пока на странице не поставят window.healed. */
async function spoilGames(page: Page, how: "slow" | "broken"): Promise<void> {
  await page.addInitScript((how) => {
    const { getAll } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...args: unknown[]) {
      if (how === "broken" && !(window as never as { healed?: boolean }).healed) throw new Error("база недоступна");
      const request = getAll.apply(this, args as never);
      if (how === "slow") {
        Object.defineProperty(request, "onsuccess", {
          set: (done: (event: Event) => void) => request.addEventListener("success", (event) => setTimeout(() => done.call(request, event), 1500)),
        });
      }
      return request;
    };
  }, how);
}

test("«Боты» из меню открываются сразу и с лицами: всё загружено заранее, и после долгой партии тоже", async ({ page, context }) => {
  test.skip(Boolean(process.env.PAGES_URL), "на живом сайте загрузка дольше, порядок проверен здесь");
  await page.clock.install();
  const loaded: string[] = [], late: string[] = [];
  page.on("requestfinished", (request) => loaded.push(request.url()));
  await page.goto("./settings/");
  await expect(page.getByRole("heading", { name: "Настройки", exact: true })).toBeVisible();
  for (const file of ["/bots/small/atom.webp", "/bots/w-menu.webp", "/bots/__next.bots.__PAGE__.txt"]) await expect.poll(() => loaded.some((url) => url.includes(file)), file).toBe(true);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);

  // Next сам хранит разделы только пять минут.
  await page.clock.fastForward("20:00");
  await context.setOffline(true);
  page.on("request", (request) => late.push(request.url()));
  await openBots(page);
  await expect(bot(page, "Атом")).toBeVisible();
  // Большие портреты и доска для будущей партии загружаются уже потом: экран их не ждёт.
  expect(late.filter((url) => /menu\.webp|\/small\/|\/bots\/(?:$|index|__next)/.test(url))).toEqual([]);
});

test("меню → «Боты»: выбор соперника и цвета, партия и возвращение к ней после перезагрузки", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  await page.goto("./lessons/");
  await openBots(page);
  await expect(page.getByRole("radio", { name: "Случайно" })).toBeChecked();
  await expect(bot(page, "Соня"), "в первый раз — ближайший к уровню 700").toBeChecked();

  await bot(page, "Борис").click();
  for (const text of ["Борис", "850", "Таксист", "Пристегнись"]) await expect(chosen(page)).toContainText(text);
  // Нажатие на лицо только выбирает.
  await expect(page.getByTestId("board")).toHaveCount(0);
  await page.getByText("Чёрные", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Чёрные" })).toBeChecked();
  await play(page).click();

  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / b /);
  const near = await page.getByTestId("board").evaluate((board) => {
    const top = (square: string) => board.querySelector(`#play-square-${square}`)!.getBoundingClientRect().top;
    return top("e8") > top("e1") ? "b" : "w";
  });
  expect(near, "свои фигуры снизу").toBe("b");
  await move(page, "a7", "a6");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/1ppppppp\/.* b /);
  const position = await fen(page);
  await expect.poll(() => savedGames(page)).toEqual([{ bot: "boris", level: 850, playerColor: "b", moves: 3 }]);

  const pickerSeen = await watchPicker(page);
  await spoilGames(page, "slow");
  await page.reload();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position!);
  expect(await pickerSeen(), "выбор бота не мелькал").toBe(false);
  expect(problems).toEqual([]);
});

test("последний соперник запомнен, а в первый раз подбирается по уровню", async ({ page }) => {
  await page.goto("./");
  await page.locator("#level").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("output[for=level]")).toHaveText("800");
  await openBots(page);
  await expect(bot(page, "Борис"), "ближе всех к уровню 800").toBeChecked();

  await bot(page, "Атом").click();
  await page.getByText("Белые", { exact: true }).click();
  await play(page).click();
  await expect(page.getByTestId("board")).toBeVisible();
  // Партия без ходов не сохраняется: снова выбор, но бот уже прежний, и он виден без прокрутки.
  await page.reload();
  await expect(bot(page, "Атом")).toBeChecked();
  await expect(bot(page, "Атом")).toBeInViewport({ ratio: 1 });
  await expect(chosen(page)).toContainText("Атом");
  await expect(page.getByRole("radio", { name: "Случайно" })).toBeChecked();
});

test("с клавиатуры: стрелки выбирают соперника, Enter начинает партию", async ({ page }) => {
  await page.goto("./bots/");
  await bot(page, "Соня").focus();
  await settled(page);
  for (const name of ["Борис", "Жанна", "Артур", "Марина", "Рустам"]) {
    await page.keyboard.press("ArrowRight");
    await expect(bot(page, name)).toBeChecked();
    await expect(bot(page, name)).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("board")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("last-bot"))).toBe("rustam");
});

test("партии не прочитались: играть всё равно можно, а повтор помогает", async ({ page }) => {
  await spoilGames(page, "broken");
  await page.goto("./bots/");
  const problem = page.getByRole("alert").filter({ hasText: "Не удалось загрузить партию" });
  await expect(problem).toBeVisible();
  await expect(play(page)).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => { (window as never as { healed: boolean }).healed = true; });
  await problem.getByRole("button", { name: "Ещё раз" }).click();
  await expect(problem).toHaveCount(0);
  await expect(play(page)).toBeVisible();
});

test("телефон: «Играть» на виду, прокручивается только список, и от выбора ничего не прыгает", async ({ page }) => {
  for (const { width, height } of PHONES) {
    await page.setViewportSize({ width, height });
    await page.goto("./bots/");
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    await settled(page);
    const list = page.getByRole("radiogroup", { name: "Кто играет" });
    const { y } = (await list.boundingBox())!;
    for (const { name } of BOTS) {
      await bot(page, name).click();
      await expect(chosen(page).getByRole("heading", { name })).toBeVisible();
      expect((await list.boundingBox())!.y, `${name}: список на месте`).toBe(y);
      const [title, box] = await chosen(page).getByText(name, { exact: true }).evaluate((node) => [node.scrollWidth, node.clientWidth]);
      expect(title, `${name}: имя целиком`).toBeLessThanOrEqual(box);
    }
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    const page_ = await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);
    expect(page_, "страница не прокручивается").toEqual([0, 0]);
    for (const target of [play(page), ...(await page.locator("label").all())]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

/** Имена под портретами: видны целиком и не налезают друг на друга. */
async function expectNames(page: Page): Promise<void> {
  const names = await page.getByRole("radiogroup", { name: "Кто играет" }).evaluate((list) =>
    [...list.querySelectorAll("label")].map((label) => {
      const text = document.createRange();
      text.selectNodeContents(label.querySelector("input ~ span ~ span")!);
      const { left, right, top } = text.getBoundingClientRect();
      return { name: text.toString(), left, right, top, edges: [list.getBoundingClientRect().left, list.getBoundingClientRect().right] };
    }));
  expect(names).toHaveLength(BOTS.length);
  for (const [i, { name, left, right, top, edges }] of names.entries()) {
    expect(left, `${name}: левый край`).toBeGreaterThanOrEqual(edges[0]);
    expect(right, `${name}: правый край`).toBeLessThanOrEqual(edges[1]);
    const before = names[i - 1];
    if (before?.top === top) expect(left - before.right, `${before.name} и ${name}`).toBeGreaterThanOrEqual(4);
  }
}

for (const [width, height] of [[874, 402], [667, 375]]) {
  test(`телефон боком ${width}×${height}: у выбранного бота и всего его ряда видны и лицо, и имя`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./bots/");
    await settled(page);
    const list = page.getByRole("radiogroup", { name: "Кто играет" });
    for (const name of ["Соня", "Рустам", "Атом", "Гоша"]) {
      await page.evaluate((id) => localStorage.setItem("last-bot", id), BOTS.find((each) => each.name === name)!.id);
      await page.reload();
      await expect(bot(page, name)).toBeChecked();
      await settled(page);
      const [box, row] = await list.evaluate((node) => {
        const cards = [...node.querySelector("section:has(:checked)")!.querySelectorAll("label")].map((card) => card.getBoundingClientRect());
        const { top, bottom } = node.getBoundingClientRect();
        return [[top, bottom], [Math.min(...cards.map((card) => card.top)), Math.max(...cards.map((card) => card.bottom))]];
      });
      expect(row[0], `${name}: лица`).toBeGreaterThanOrEqual(box[0] - 1);
      expect(row[1], `${name}: имена`).toBeLessThanOrEqual(box[1] + 1);
    }
    await expectNames(page);
    for (const { name } of BOTS) {
      await bot(page, name).click();
      const [title, box] = await chosen(page).getByText(name, { exact: true }).evaluate((node) => [node.scrollWidth, node.clientWidth]);
      expect(title, `${name}: имя целиком`).toBeLessThanOrEqual(box);
      const [text, button] = [await chosen(page).getByText(BOTS.find((each) => each.name === name)!.hello).boundingBox(), await play(page).boundingBox()];
      expect(text!.y + text!.height, `${name}: реплика над кнопками`).toBeLessThan(button!.y - 48);
    }
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth])).toEqual([0, 0]);
  });
}

test("самый узкий телефон: имена не слипаются и не обрезаны, список на месте", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./bots/");
  await settled(page);
  await expectNames(page);
  const list = page.getByRole("radiogroup", { name: "Кто играет" });
  const { y } = (await list.boundingBox())!;
  for (const { name } of BOTS) {
    await bot(page, name).click();
    const [title, box] = await chosen(page).getByText(name, { exact: true }).evaluate((node) => [node.scrollWidth, node.clientWidth]);
    expect(title, `${name}: имя целиком`).toBeLessThanOrEqual(box);
    expect((await list.boundingBox())!.y, `${name}: список на месте`).toBe(y);
  }
});
