import { expect, test, type Page } from "@playwright/test";
import { closeEnd, fen, move, settled } from "./helpers";
import { FakeTable, FRIEND, openTable } from "./friendtable";

const OPENING = ["e2e4", "e7e5"];
const status = (page: Page) => page.getByTestId("table-status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const myClock = (page: Page) => page.getByRole("timer", { name: "Мои часы" });
const rivalClock = (page: Page) => page.getByRole("timer", { name: `Часы: ${FRIEND.name}` });
const review = (page: Page) => page.getByRole("link", { name: "Разобрать партию" });
const seconds = (text: string) => text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
const time = async (clock: ReturnType<typeof myClock>) => seconds(await clock.innerText());
/** Второе касание того же места не считается, поэтому нажимаем со скоростью человека. */
const calm = (page: Page) => page.waitForTimeout(550);

test("ход виден до ответа сервера, а подтверждение доску не трогает", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const table = await openTable(page, { moves: OPENING });
  await expect(status(page)).toContainText("Твой ход");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Партия с другом: ${FRIEND.name}`);
  table.silent = true;
  await move(page, "g1", "f3");
  // Сервер ещё молчит.
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/5N2\/.* b /);
  await expect(status(page)).toContainText(`Ходит ${FRIEND.name}`);
  await expect.poll(() => table.sent("move")).toMatchObject([{ ply: 2, uci: "g1f3" }]);
  await expect(rivalClock(page)).toHaveAttribute("data-running", "true");
  const changes = await page.evaluateHandle(() => {
    const seen: string[] = [];
    new MutationObserver((all) => all.forEach(({ type, attributeName }) => seen.push(`${type} ${attributeName ?? ""}`))).observe(
      document.querySelector("[data-testid=board]")!, { subtree: true, childList: true, attributes: true },
    );
    return seen;
  });
  await page.waitForTimeout(400);
  await changes.evaluate((seen) => void (seen.length = 0));
  table.move("g1f3");
  await page.waitForTimeout(300);
  expect(await changes.jsonValue(), "подтверждение").toEqual([]);
  table.move("b8c6");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^r1bqkbnr\/pppp1ppp\/2n5\/.* w /);
  await expect(status(page)).toContainText("Твой ход");
  expect(problems).toEqual([]);
});

test("друг берёт фигуру, а я сразу беру в ответ: нажатие не теряется, пока его фигура ещё едет", async ({ page, isMobile }) => {
  test.setTimeout(60_000);
  const TAKES = ["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5e5", "f1e2"];
  const table = await openTable(page, { moves: TAKES });
  const at = async (square: string) => {
    const box = (await page.locator(`#play-square-${square}`).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await settled(page);
  const [knight, taken] = [await at("g1"), await at("e2")];
  /** Палец или мышь опускается и через hold мс поднимается: за это время езда может кончиться. */
  const press = async ({ x, y }: { x: number; y: number }, hold: number) => {
    if (isMobile && !hold) return page.touchscreen.tap(x, y);
    if (isMobile) {
      return page.evaluate(async ([x, y, hold]) => {
        // Палец, как и на настоящем телефоне, до конца держится за то, чего коснулся.
        const target = document.elementFromPoint(x, y)!;
        const finger = (type: string) => {
          const touch = { identifier: 1, target, clientX: x, clientY: y };
          const on = type === "touchstart" ? [touch] : [];
          // Настоящий TouchEvent скрипту создать не дают.
          target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: on, targetTouches: on, changedTouches: [touch] }));
        };
        finger("touchstart");
        await new Promise((done) => setTimeout(done, hold));
        finger("touchend");
      }, [x, y, hold]);
    }
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(hold);
    await page.mouse.up();
  };
  for (const [wait, hold] of [[0, 0], [40, 60], [80, 60], [100, 0], [120, 60], [140, 0], [220, 0]]) {
    table.say({ t: "game", game: table.start({ moves: TAKES }) });
    await expect(status(page)).toContainText(`Ходит ${FRIEND.name}`);
    await calm(page);
    table.move("e5e2");
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
    await press(knight, 0);
    await page.waitForTimeout(wait);
    await press(taken, hold);
    await expect(page.getByTestId("board"), `пауза ${wait}, нажатие ${hold}`).toHaveAttribute("data-fen", /^rnb1kbnr\/ppp1pppp\/8\/8\/8\/2N5\/PPPPNPPP\/R1BQK2R b /);
  }
});

test("чёрными доска повёрнута моей стороной, «Перевернуть» меняет местами и игроков", async ({ page }) => {
  await openTable(page, { moves: ["e2e4"] }, "b");
  const top = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
  const board = await page.getByTestId("board").boundingBox();
  const low = async (square: string) => (await page.locator(`#play-square-${square}`).boundingBox())!.y;
  expect(await low("e8")).toBeGreaterThan(await low("e1"));
  expect(await top("my-bar")).toBeGreaterThan(await top("rival-bar"));
  await button(page, "Перевернуть доску").click();
  await expect.poll(() => low("e1")).toBeGreaterThan(await low("e8"));
  expect(await top("my-bar")).toBeLessThan(await top("rival-bar"));
  expect(await page.getByTestId("board").boundingBox()).toEqual(board);
});

test("ход заранее срабатывает вместе с ходом друга", async ({ page }) => {
  const table = await openTable(page, { moves: [...OPENING, "g1f3"] });
  await move(page, "f1", "b5");
  expect(table.sent("move")).toEqual([]);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/1B2p3\//);
  table.move("b8c6");
  await expect.poll(() => table.sent("move")).toMatchObject([{ ply: 4, uci: "f1b5", spent: 0 }]);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^r1bqkbnr\/pppp1ppp\/2n5\/1B2p3\/.* b /);
  // Передумать: нажатие на пустое поле.
  await move(page, "b1", "c3");
  await page.locator("#play-square-e6").click();
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /2N/);
});

test("часы: идут только у того, чей ход, а под конец видны десятые", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING, clocks: { w: 90_000, b: 300_000, running: "w" } });
  await expect(rivalClock(page)).toHaveText("5:00");
  const first = await time(myClock(page));
  expect(first).toBeLessThanOrEqual(90);
  await expect.poll(() => time(myClock(page))).toBeLessThan(first - 1);
  await expect(rivalClock(page)).toHaveText("5:00");
  await expect(myClock(page).locator("[data-hurry]")).toHaveCount(0);

  await move(page, "g1", "f3");
  const mine = await myClock(page).innerText();
  await expect(rivalClock(page)).toHaveText("4:58");
  await expect(myClock(page), "после хода мои часы стоят").toHaveText(mine);

  table.game!.clocks = { w: 21_500, b: 200_000, running: "b" };
  table.move("b8c6", 0);
  await expect(myClock(page)).toHaveText(/^0:2[12]$/);
  const width = (await myClock(page).boundingBox())!.width;
  await expect(myClock(page)).toHaveText(/^0:1\d\.\d$/);
  await expect(myClock(page).locator("[data-hurry]")).toHaveCount(1);
  expect((await myClock(page).boundingBox())!.width).toBe(width);
});

test("время вышло: на часах 0:00, пока сервер не объявит итог", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING, clocks: { w: 1500, b: 300_000, running: "w" } });
  await expect(myClock(page)).toHaveText("0:00");
  await expect(status(page)).toContainText("Твой ход");
  table.end("b", "time");
  await expect(status(page)).toHaveText(/^Поражение.*Время вышло$/);
  await expect(myClock(page)).toHaveText("0:00");
});

test("часы не перерисовывают остальной экран", async ({ page }) => {
  await openTable(page, { moves: OPENING, clocks: { w: 15_000, b: 300_000, running: "w" } });
  await settled(page);
  const outside = await page.evaluate(async () => {
    const seen: string[] = [];
    const watcher = new MutationObserver((all) => all.forEach(({ target }) => (target as Element).parentElement?.closest("[role=timer]") || seen.push((target as Element).outerHTML?.slice(0, 80) ?? "")));
    watcher.observe(document.querySelector("main")!, { subtree: true, childList: true, attributes: true, characterData: true });
    await new Promise((resolve) => setTimeout(resolve, 700));
    return seen;
  });
  expect(outside).toEqual([]);
});

test("ничья: предложить, отозвать, отказ, предложение друга, согласие", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  await button(page, "Предложить ничью").click();
  await expect(status(page)).toContainText("Ждём ответа о ничьей");
  await calm(page);
  await button(page, "Отозвать предложение ничьей").click();
  await expect(status(page)).not.toContainText("ничьей");
  await expect(button(page, "Предложить ничью"), "одно предложение на свой ход").toBeDisabled();
  await move(page, "g1", "f3");
  table.move("b8c6");
  await expect(status(page)).toContainText("Твой ход");
  await calm(page);
  await button(page, "Предложить ничью").click();
  await expect.poll(() => table.game!.draw).toBe("w");
  table.draw(null);
  await expect(status(page)).toContainText("Ничьей не будет, играем дальше");
  await expect(button(page, "Предложить ничью")).toBeDisabled();

  table.draw("b");
  await expect(status(page)).toContainText("Друг предлагает ничью");
  await button(page, "Отклонить").click();
  await expect(button(page, "Сдаться")).toBeVisible();
  await expect.poll(() => table.game!.draw).toBeNull();
  table.draw("b");
  await calm(page);
  table.silent = true;
  await button(page, "Принять ничью").click();
  // Итог виден до ответа сервера, а разбор откроется после него.
  await expect(status(page)).toHaveText("НичьяПо согласию");
  await expect(button(page, "Разобрать партию")).toBeDisabled();
  table.end(null, "agreed");
  await expect(page.getByTestId("rating")).toHaveText("Рейтинг: 800 → 800 (0)");
  await expect(review(page)).toHaveAttribute("href", /\/review\/?\?id=friend-1$/);
});

test("предложение ничьей не попадает под палец, который шёл к другой кнопке", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  await settled(page);
  /** Что под пальцем в тот миг, когда на месте «Перевернуть» появилась «Принять ничью». */
  const under = page.evaluate(() => new Promise<string | undefined>((resolve) => {
    new MutationObserver((_, watcher) => {
      const button = [...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Принять ничью");
      if (!button) return;
      watcher.disconnect();
      const { x, y, width, height } = button.getBoundingClientRect();
      resolve(document.elementFromPoint(x + width / 2, y + height / 2)?.closest("button")?.innerText ?? "ничего");
    }).observe(document.body, { subtree: true, childList: true });
  }));
  await page.waitForTimeout(100);
  table.draw("b");
  expect(await under).toBe("ничего");
  await button(page, "Принять ничью").click();
  await expect(status(page)).toContainText("Ничья");
});

test("сдача с подтверждением", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  await button(page, "Сдаться").click();
  await button(page, "Играть дальше").click();
  await calm(page);
  await button(page, "Сдаться").click();
  await expect(button(page, "Играть дальше")).toBeVisible();
  expect(table.sent("resign")).toEqual([]);
  await calm(page);
  await button(page, "Сдаться").click();
  await expect(status(page)).toHaveText("ПоражениеРейтинг: 800 → 780 (−20)Партия сдана");
  await expect(page.getByTestId("rating")).toHaveText("Рейтинг: 800 → 780 (−20)");
  await expect(page.getByTestId("rival-bar")).toContainText("(832)");
  // Прошлые ходы можно листать и после конца.
  await closeEnd(page);
  const end = await fen(page);
  await page.getByRole("button", { name: "Предыдущий ход" }).click();
  expect(await fen(page)).not.toBe(end);
});

test("мат: победа, рейтинг, крестик возвращает к друзьям", async ({ page }) => {
  const table = await openTable(page, { moves: ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6"] });
  await move(page, "h5", "f7");
  await expect(status(page)).toHaveText(/^Победа.*Мат$/);
  await expect(page.getByTestId("rating")).toHaveText("Рейтинг: 800 → 820 (+20)");
  await closeEnd(page);
  await expect(page.getByTestId("board"), "доска остаётся на экране").toBeVisible();
  await button(page, "К друзьям").click();
  await expect(page.getByTestId("board")).toHaveCount(0);
  // После переподключения законченная партия не всплывает.
  table.welcome();
  await page.waitForTimeout(300);
  await expect(page.getByTestId("board")).toHaveCount(0);
});

test("первый ход: обратный отсчёт, а без него партия отменяется", async ({ page }) => {
  const table = await openTable(page, { firstMove: 42_000 });
  await expect(status(page)).toContainText(/Твой ходНа первый ход осталось 0:4[012]/);
  await expect(button(page, "Предложить ничью")).toBeDisabled();
  await move(page, "e2", "e4");
  await expect(status(page)).toContainText(/Ходит KnightRunЖдём первый ход (1:00|0:59)/);
  await expect(myClock(page)).toHaveText("10:00");
  table.end(null, "aborted");
  await expect(status(page)).toHaveText("Партия отмененаПервый ход не сделан");
  await expect(review(page)).toHaveCount(0);
  await expect(page.getByTestId("rating")).toHaveCount(0);
  await button(page, "К друзьям").last().click();
  await expect(page.getByTestId("board")).toHaveCount(0);
});

test("друг ушёл: отсчёт, потом «Забрать победу»; вернулся — обычные кнопки", async ({ page }) => {
  const table = await openTable(page, { moves: [...OPENING, "g1f3"] });
  table.away(24_000);
  await expect(status(page)).toHaveText(/^Друг не на связиЧасы стоят 0:2[4-6]$/);
  await expect(rivalClock(page), "без связи его время не идёт").not.toHaveAttribute("data-running");
  await expect(button(page, "Забрать победу")).toHaveCount(0);
  table.away(null);
  await expect(status(page)).not.toContainText("не на связи");
  await expect(rivalClock(page)).toHaveAttribute("data-running", "true");
  table.away(58_500);
  await expect(button(page, "Сдаться")).toBeVisible();
  await expect(button(page, "Забрать победу")).toBeVisible();
  // Друг вернулся, но сообщение об этом ещё в пути.
  table.game!.away = { w: null, b: null };
  await button(page, "Забрать победу").click();
  await expect(status(page)).toContainText("Друг уже вернулся");
  table.away(61_000);
  await calm(page);
  await button(page, "Забрать победу").click();
  await expect(status(page)).toHaveText(/^Победа.*Друга нет на связи$/);
});

test("обрыв: доска остаётся, ход досылается после возвращения", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  const board = await page.getByTestId("board").boundingBox();
  await table.cut();
  await expect(status(page)).toContainText("Нет связи");
  await move(page, "g1", "f3");
  const mine = await fen(page);
  expect(mine).toMatch(/\/5N2\/.* b /);
  await expect(status(page)).toContainText("Ход отправится сам");
  await expect(status(page)).toContainText("Нет связи, часы стоят");
  await expect(myClock(page), "без связи время не идёт").not.toHaveAttribute("data-running");
  const stood = await myClock(page).innerText();
  await page.waitForTimeout(1500);
  await expect(myClock(page)).toHaveText(stood);
  expect(table.sent("move")).toEqual([]);
  table.down = false;
  await expect.poll(() => table.sent("move"), { timeout: 20_000 }).toMatchObject([{ ply: 2, uci: "g1f3" }]);
  await expect(status(page)).toContainText(`Ходит ${FRIEND.name}`);
  expect(await fen(page)).toBe(mine);
  await expect(rivalClock(page)).toHaveAttribute("data-running", "true");
  expect(await page.getByTestId("board").boundingBox()).toEqual(board);
});

test("перезагрузка посреди партии: список друзей не мигает, а после конца партии он сразу на месте", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  table.silent = true;
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Возвращаемся к партии" })).toBeVisible();
  await expect(page.locator("#my-nick")).toHaveCount(0);
  table.silent = false;
  table.welcome();
  await expect(page.getByTestId("board")).toBeVisible();
  table.end("w", "resign");
  await expect(review(page)).toBeVisible();
  table.silent = true;
  await page.reload();
  await expect(page.locator("#my-nick")).toBeVisible();
});

test("после обрыва сервер главнее", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  await table.cut();
  await move(page, "g1", "f3");
  table.game!.moves = [...OPENING, "d2d4", "e5d4"];
  table.down = false;
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /\/3pP3\/8\/PPP2PPP\/RNBQKBNR w /, { timeout: 20_000 });
  await expect(status(page)).toContainText("Твой ход");
  expect(table.sent("move")).toEqual([]);
});

test("реванш: зову я, отказ, зовёт друг, новая партия с чистой доски", async ({ page }) => {
  const table = await openTable(page, { moves: OPENING });
  table.end("w", "resign");
  await expect(status(page)).toHaveText(/^Победа.*Друг сдаёт партию$/);
  // Реванш есть и под доской, когда окно итога закрыто.
  await closeEnd(page);
  await button(page, "Реванш").click();
  await expect(status(page)).toContainText("Ждём ответа на реванш");
  await expect(button(page, "Отменить")).toBeEnabled();
  const mine = table.challenges[0];
  table.lists();
  table.say({ t: "declined", challenge: mine.id, by: FRIEND });
  await expect(status(page)).toContainText("KnightRun сейчас не играет");
  await expect(button(page, "Реванш")).toBeVisible();

  table.lists(table.invite("friend"));
  await expect(status(page)).toContainText("KnightRun зовёт на реванш");
  await calm(page);
  await button(page, "Принять реванш").click();
  await expect.poll(() => table.sent("accept")).toMatchObject([{ challenge: "rematch-friend" }]);
  table.challenges = [];
  table.say({ t: "game", game: table.start() });
  await expect(status(page)).toContainText("Твой ход");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w /);
  await expect(button(page, "Сдаться")).toBeVisible();
});

test("с подтверждением ходов кнопки стоят под доской", async ({ page, isMobile }) => {
  const table = await openTable(page, { moves: OPENING });
  await button(page, "Настройки партии").click();
  const sheet = page.getByRole("dialog", { name: "Настройки партии" });
  await expect(sheet.getByRole("switch"), "только то, что работает в партии с другом").toHaveCount(6);
  await expect(sheet).not.toContainText(/тренер|оценки|Все настройки/i);
  await sheet.getByRole("switch", { name: "Подтверждать каждый ход" }).click();
  if (isMobile) {
    // На самом узком телефоне выбранное значение не налезает на кружок с вопросом.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 568 });
    const about = (await sheet.getByRole("button", { name: "Что такое «Предварительный ход»?" }).locator("span").boundingBox())!;
    expect((await sheet.getByText("Несколько").first().boundingBox())!.x).toBeGreaterThan(about.x + about.width);
    await page.setViewportSize(size);
  }
  await button(page, "Закрыть").click();
  await move(page, "g1", "f3");
  await expect(status(page)).toContainText("Подтверди ход");
  expect(table.sent("move")).toEqual([]);
  await button(page, "Подтвердить").click();
  await expect.poll(() => table.sent("move")).toMatchObject([{ uci: "g1f3" }]);
});

test("честная игра: ни подсказок, ни оценок, ни шкалы", async ({ page }) => {
  const table = await openTable(page, { moves: [...OPENING, "g1f3"] });
  table.move("d8h4");
  await move(page, "f3", "h4");
  await expect(page.getByRole("meter")).toHaveCount(0);
  await expect(page.locator(".badge-pop")).toHaveCount(0);
  await expect(page.getByTestId("arrows").locator("> *")).toHaveCount(0);
  await expect(button(page, "Подсказка")).toHaveCount(0);
  await expect(page.getByTestId("won")).toContainText("Взято у друга: ферзь");
  await expect(page.getByTestId("lost")).toContainText("Потеряно: ничего");
});

/** Телефон: блоки не налезают друг на друга, промежутки ровные, прокрутки нет, кнопки крупные. Возвращает место доски. */
async function expectLayout(page: Page, state: string): Promise<number[]> {
  await settled(page);
  const seen = await page.locator(".stage").evaluate((stage) => {
    const box = stage.getBoundingClientRect();
    const blocks = [...stage.children].filter((block) => block.getBoundingClientRect().height > 0 && getComputedStyle(block).position !== "absolute");
    const edges = blocks.map((block) => block.getBoundingClientRect());
    const { paddingBottom, rowGap } = getComputedStyle(stage);
    const home = parseFloat(paddingBottom) - parseFloat(rowGap);
    const board = stage.querySelector("[data-testid=board]")!.getBoundingClientRect();
    const buttons = [...document.querySelectorAll<HTMLElement>("main button, main a")].filter((one) => !one.closest("[data-testid=board]") && one.getClientRects().length > 0);
    const status = document.querySelector("[data-testid=table-status]")!;
    // Плашка или, на низком экране, шапка: слова не должны из неё вылезать.
    const card = status.parentElement!.getBoundingClientRect();
    const words = [...status.querySelectorAll("p")];
    return {
      gaps: [...edges.map(({ top }, i) => top - (i ? edges[i - 1].bottom : box.top)), box.bottom - home - edges.at(-1)!.bottom],
      low: buttons.filter((one) => one.offsetHeight < 44).map((one) => one.innerText || one.ariaLabel),
      cut: buttons.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.innerText),
      scroll: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
      // Слова состояния не обрезаны и не вылезают из своей строки.
      words: words.filter((line) => line.scrollHeight > line.clientHeight + 1 || line.scrollWidth > line.clientWidth).map((line) => line.textContent),
      spill: words.some((line) => line.getBoundingClientRect().bottom > card.bottom || line.getBoundingClientRect().top < card.top),
      board: [board.x, board.y, board.width].map((n) => Math.round(n * 10) / 10),
    };
  });
  expect(Math.min(...seen.gaps), `${state}: промежутки ${seen.gaps}`).toBeGreaterThanOrEqual(8);
  expect(Math.max(...seen.gaps) - Math.min(...seen.gaps), `${state}: промежутки ${seen.gaps}`).toBeLessThanOrEqual(2);
  expect(Math.max(...seen.gaps), `${state}: пустота ${seen.gaps}`).toBeLessThanOrEqual(26);
  expect({ low: seen.low, cut: seen.cut, scroll: seen.scroll, words: seen.words, spill: seen.spill }, state).toEqual({ low: [], cut: [], scroll: [0, 0], words: [], spill: false });
  return seen.board;
}

/** Все состояния партии по очереди. after вызывается в каждом. */
export async function everyState(page: Page, after: (state: string) => Promise<void>): Promise<void> {
  const table = new FakeTable();
  table.start({ firstMove: 42_000 });
  await table.attach(page);
  await page.goto("./friends/");
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(status(page)).toContainText("На первый ход");
  // Доска — отдельный файл: на занятом компьютере она приходит позже слов.
  await expect(page.getByTestId("board")).toBeVisible();
  await after("01-первый-ход");
  await move(page, "e2", "e4");
  await expect(status(page)).toContainText("Ждём первый ход");
  await after("02-ждём-друга");
  for (const [i, uci] of ["d7d5", "e4d5", "d8d5", "b1c3", "d5e5", "f1e2", "e5e2"].entries()) {
    table.move(uci);
    if (i % 2 === 0) await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
  }
  await expect(status(page)).toContainText("Твой ход");
  await after("03-твой-ход");
  await page.getByRole("button", { name: "Предыдущий ход" }).filter({ visible: true }).click();
  await expect(button(page, "К партии")).toBeVisible();
  await after("04-прошлые-ходы");
  await button(page, "К партии").click();
  await move(page, "g1", "e2");
  await expect(status(page)).toContainText("Ходит KnightRun");
  await after("05-ходит-друг");
  await move(page, "e1", "g1");
  await after("06-ход-заранее");
  await page.locator("#play-square-e5").click();
  await button(page, "Предложить ничью").click();
  await expect(status(page)).toContainText("Ждём ответа о ничьей");
  await after("07-жду-ответа-о-ничьей");
  table.draw(null);
  await expect(status(page)).toContainText("Ничьей не будет");
  await after("08-ничьей-не-будет");
  table.away(24_000);
  await expect(status(page)).toContainText("не на связи");
  await after("09-друга-нет");
  table.away(70_000);
  await expect(button(page, "Забрать победу")).toBeVisible();
  await after("10-забрать-победу");
  table.away(null);
  table.move("g8f6");
  table.draw("b");
  await expect(button(page, "Принять ничью")).toBeVisible();
  await after("11-друг-предлагает-ничью");
  table.draw(null);
  await expect(button(page, "Сдаться")).toBeVisible();
  await page.waitForTimeout(550);
  await button(page, "Сдаться").click();
  await after("12-сдаться");
  await button(page, "Играть дальше").click();
  await table.cut();
  await expect(status(page)).toContainText("Нет связи");
  await after("13-нет-связи");
  await move(page, "e1", "g1");
  await expect(status(page)).toContainText("Ход отправится сам");
  await after("14-ход-ждёт-связи");
  table.down = false;
  await expect(status(page)).toContainText("Ходит KnightRun", { timeout: 20_000 });
  table.end("w", "time");
  await expect(review(page)).toBeVisible();
  await closeEnd(page);
  await after("15-победа");
  await button(page, "Реванш").click();
  await expect(button(page, "Отменить")).toBeEnabled();
  await after("16-жду-реванша");
  const mine = table.challenges[0];
  table.lists();
  table.say({ t: "declined", challenge: mine.id, by: FRIEND });
  await expect(button(page, "Реванш")).toBeVisible();
  await after("17-друг-не-играет");
  table.lists(table.invite("friend"));
  await expect(button(page, "Принять реванш")).toBeVisible();
  await after("18-друг-зовёт-на-реванш");
  for (const [winner, reason, name] of [["b", "mate", "19-поражение"], [null, "time-material", "20-ничья"], [null, "aborted", "21-отменена"]] as const) {
    table.challenges = [];
    table.say({ t: "game", game: table.start({ moves: reason === "aborted" ? [] : OPENING }) });
    await expect(button(page, "Сдаться")).toBeVisible();
    table.end(winner, reason);
    await expect(button(page, "К друзьям").first()).toBeVisible();
    // У отменённой партии итога нет.
    if (reason !== "aborted") await closeEnd(page);
    await after(name);
  }
}

for (const [width, height] of [[402, 874], [402, 812], [393, 659], [375, 667], [320, 568]]) {
  test(`раскладка ${width}×${height}: доска стоит на месте во всех состояниях`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "Это экран телефона");
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    let board: number[] | null = null;
    await everyState(page, async (state) => {
      const now = await expectLayout(page, state);
      board ??= now;
      expect(now, state).toEqual(board);
    });
    expect(board![2], "доска почти во всю ширину").toBeGreaterThanOrEqual(width * 0.92);
  });
}

test("компьютер: доска слева, панель справа, ничего не двигается", async ({ page, isMobile }) => {
  test.skip(isMobile, "Это экран компьютера");
  test.setTimeout(90_000);
  const place = () => page.evaluate(() => ["board", "my-bar", "rival-bar", "table-status"].map((id) => {
    const { x, y, width, height } = document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
    return id === "table-status" ? [x] : [x, y, width, height].map(Math.round);
  }));
  let first: number[][] | null = null;
  await everyState(page, async (state) => {
    await settled(page);
    const now = await place();
    first ??= now;
    expect(now, state).toEqual(first);
    expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]), state).toEqual([0, 0]);
  });
  const [board, mine] = first!;
  expect(mine[0]).toBeGreaterThan(board[0] + board[2]);
});

test("компьютер: длинная партия прокручивается внутри панели", async ({ page, isMobile }) => {
  test.skip(isMobile, "Это экран компьютера");
  const table = await openTable(page, { moves: OPENING });
  const board = await page.getByTestId("board").boundingBox();
  const dance = ["g1f3", "g8f6", "f3g1", "f6g8"];
  table.challenges = [];
  table.game!.moves = [...OPENING, ...Array.from({ length: 40 }, () => dance).flat()];
  table.say({ t: "game", game: table.game! });
  const list = page.getByRole("list", { name: "Ходы партии" });
  await expect(list).toContainText("81.");
  expect(await page.getByTestId("board").boundingBox()).toEqual(board);
  // Последний ход виден: список сам прокрутился до него.
  await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
});
