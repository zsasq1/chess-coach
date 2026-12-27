import { expect, test, type Page } from "@playwright/test";
import { askCoach, bubble, calm, closeEnd, fen, move, myTurn, newGame, settled, undoButton } from "./helpers";
import { putGame, sample } from "./report";
import { expectStage, PHONES } from "./stage";

const status = (page: Page) => page.getByTestId("rival-status");
const sound = (page: Page, state: "Выключить" | "Включить") => page.getByRole("button", { name: `${state} голос и сообщения` });
const boardBox = async (page: Page) => Object.values((await page.getByTestId("board").boundingBox())!).map(Math.round);

/** Ни облачка, ни точек, ни записи в разговоре. Портрет, имя и состояние на месте. */
async function expectQuiet(page: Page, state: string | RegExp): Promise<void> {
  await expect(status(page)).toHaveText(state);
  await expect(bubble(page)).toHaveCount(0);
  await expect(page.getByRole("log").locator("> div:not(:last-child)")).toHaveCount(0);
  await expect(page.getByText("Виктор", { exact: true }).filter({ visible: true })).toBeVisible();
}

/** Записывает каждое появление облачка: между проверками оно могло бы мелькнуть. */
const watchBubble = (page: Page) =>
  page.evaluate(() => {
    const seen: string[] = ((window as never as { bubbles: string[] }).bubbles = []);
    new MutationObserver(() => {
      const box = document.querySelector("[data-testid=coach-bubble]");
      if (box) seen.push(box.textContent!);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
const bubbles = (page: Page) => page.evaluate(() => (window as never as { bubbles: string[] }).bubbles);

/** Выключает звук на экране новой партии и начинает её белыми. */
async function begin(page: Page): Promise<void> {
  await page.goto("./settings/");
  await page.getByRole("switch", { name: "Голос и сообщения тренера" }).click();
  await expect(page.getByText("Сейчас тренер молчит.")).toBeVisible();
  // Запись в базу браузера занимает миг, а тест уходит со страницы сразу.
  await page.waitForTimeout(300);
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  // «Подсказка» стоит там же, где была «Начать партию»: слишком быстрое второе нажатие сайт не засчитывает.
  await calm(page);
}

test("без звука тренер молчит: начало, ход, ошибка, возврат и сдача", async ({ page }) => {
  await begin(page);
  await watchBubble(page);
  await expectQuiet(page, "Твой ход");
  await move(page, "e2", "e4");
  await myTurn(page);
  await expectQuiet(page, "Твой ход");

  const before = await fen(page);
  await move(page, "f1", "a6");
  await expect(page.getByRole("button", { name: "Играть дальше" })).toBeVisible();
  await expect(page.getByTestId("board"), "ответ на ошибку виден на доске").toHaveAttribute("data-fen", / w /);
  await expectQuiet(page, "Зевок. Твой выбор");
  await undoButton(page).click();
  await myTurn(page);
  expect(await fen(page)).toBe(before);
  await expectQuiet(page, "Твой ход");

  await move(page, "f1", "a6");
  await expect(status(page)).toHaveText("Зевок. Твой выбор");
  await page.getByRole("button", { name: "Играть дальше" }).click();
  await expectQuiet(page, "Твой ход");
  await calm(page);
  await page.getByRole("button", { name: "Сдаться" }).click();
  await page.getByRole("button", { name: "Сдаться" }).click();
  await closeEnd(page);
  await expectQuiet(page, "ПоражениеПартия закончилась сдачей.");
  await expect(page.getByRole("link", { name: "Разобрать партию" })).toBeVisible();
  expect(await bubbles(page), "облачко не мелькнуло ни разу").toEqual([]);
});

test("подсказка и ответ на вопрос приходят и без звука, а с ходом исчезают", async ({ page }) => {
  await begin(page);
  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(bubble(page)).toBeVisible();
  await page.getByRole("button", { name: "Какая фигура?" }).click();
  await expect(bubble(page)).toContainText("Присмотрись к одной фигуре");
  await page.getByRole("button", { name: "Показать ход" }).click();
  await expect(bubble(page)).toContainText("Лучший ход здесь");
  await move(page, "e2", "e4");
  await expect(bubble(page)).toHaveCount(0);
  await myTurn(page);
  await expect(status(page)).toHaveText("Твой ход");

  // Ключа нет, поэтому ответ — объяснение, как его добавить. Но это ответ, и он виден.
  await askCoach(page, "Почему не конь c3?");
  await expect(page.getByText(/^Сейчас не могу ответить/).filter({ visible: true }).first()).toBeVisible();
  const close = page.getByRole("button", { name: "Закрыть" });
  if (await close.isVisible()) await close.click();
  await expect(bubble(page)).toContainText("Почему не конь c3?");
  await expect(bubble(page)).toContainText("Сейчас не могу ответить");
  await page.waitForTimeout(300);
  await page.reload();
  await myTurn(page);
  await expect(status(page), "старый ответ после перезагрузки не всплывает").toHaveText("Твой ход");
  await expect(bubble(page)).toHaveCount(0);
});

test("звук выключили посреди партии: реплика исчезает сразу, включили — тренер говорит со следующего хода", async ({ page }) => {
  await page.goto("./");
  await newGame(page);
  await expect(bubble(page)).toContainText("Начинаем!");
  await settled(page);
  const board = await boardBox(page);
  // С клавиатуры: кнопка одна на оба вида, и фокус с неё не слетает.
  await sound(page, "Выключить").press("Enter");
  await expect(bubble(page)).toHaveCount(0);
  await expect(status(page)).toHaveText("Твой ход");
  await expect(sound(page, "Включить")).toBeFocused();
  expect(await boardBox(page)).toEqual(board);
  await move(page, "e2", "e4");
  await myTurn(page);
  await expect(bubble(page)).toHaveCount(0);

  await sound(page, "Включить").click();
  await expect(bubble(page), "старая реплика не возвращается").toHaveCount(0);
  await page.waitForTimeout(300);
  await page.reload();
  await myTurn(page);
  await expect(bubble(page), "и после перезагрузки тоже").toHaveCount(0);
  await move(page, "d2", "d3");
  await expect(bubble(page)).toBeVisible();
  await expect(bubble(page)).toContainText(/Мой ответ|Подожди|Давай|Ой|Стоп|Не спеши|Остановись/);
  await settled(page);
  expect(await boardBox(page)).toEqual(board);
});

test("мат: без звука итог и причина стоят рядом с именем, а реплика из сохранённой партии не всплывает", async ({ page }) => {
  await begin(page);
  await putGame(page, {
    ...sample("win"), id: "quiet-mate", playerColor: "w", startFen: "7k/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", outcome: null, reason: null, opening: null,
    chat: [{ id: "1", from: "coach", text: "Старая реплика." }],
    moves: [{ uci: "h8g8", san: "Kg8", by: "coach", fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 1 2", white: 0.9, score: "5.0" }],
  });
  await page.goto("./");
  await myTurn(page);
  await expect(status(page)).toHaveText("Твой ход");
  await expect(bubble(page)).toHaveCount(0);
  await move(page, "a1", "a8");
  await expect(status(page)).toHaveText("ПобедаМат.");
  await expect(bubble(page)).toHaveCount(0);
});

test("сбои видны и без звука, а доска стоит на месте", async ({ page }) => {
  await begin(page);
  const board = await boardBox(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException("", "QuotaExceededError"); };
  });
  await move(page, "e2", "e4");
  await myTurn(page);
  await expect(page.getByText(/^Партия пока не сохранена\./).filter({ visible: true })).toBeVisible();
  await expect(status(page)).toHaveText("Твой ход");
  // Движок упал: об этом сказано на месте карточки, и есть что нажать.
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Object.assign(window, { repair: () => (Worker.prototype.postMessage = send) });
    Worker.prototype.postMessage = function () { this.onerror?.(new ErrorEvent("error", { message: "" })); };
  });
  await move(page, "d2", "d3");
  await expect(page.getByRole("alert").filter({ hasText: "Шахматный движок остановился" })).toBeVisible();
  await page.evaluate(() => (window as never as { repair(): void }).repair());
  await page.getByRole("button", { name: "Продолжить" }).click();
  await myTurn(page);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /3PP3|3P4/);
  await expect(page.getByRole("alert").filter({ hasText: "движок" })).toHaveCount(0);
  await expect(bubble(page)).toHaveCount(0);
  expect(await boardBox(page)).toEqual(board);
});

for (const { width, height, control } of PHONES) {
  test(`без звука доска не двигается, а карточка занимает всё место облачка, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await newGame(page);
    await expect(bubble(page)).toBeVisible();
    await settled(page);
    const board = await expectStage(page, control, "со звуком");
    const face = () => page.getByTestId("coach-face").filter({ visible: true }).boundingBox();
    const portrait = await face();
    const before = (await sound(page, "Выключить").boundingBox())!;

    await sound(page, "Выключить").click();
    await settled(page);
    expect(await expectStage(page, control, "без звука")).toEqual(board);
    expect(await face(), "портрет на месте").toEqual(portrait);
    await page.waitForTimeout(300);
    const after = (await sound(page, "Включить").boundingBox())!;
    expect(Math.hypot(after.x - before.x, after.y - before.y), "кнопка осталась под пальцем").toBeLessThan(16);
    expect([after.width, after.height]).toEqual([44, 44]);

    await page.getByRole("button", { name: "Подсказка" }).click();
    await expect(bubble(page)).toBeVisible();
    await settled(page);
    expect(await expectStage(page, control, "подсказка без звука")).toEqual(board);
    await move(page, "e2", "e4");
    expect(await expectStage(page, control, "тренер ходит")).toEqual(board);
    await myTurn(page);
    await move(page, "f1", "a6");
    await expect(status(page)).toHaveText("Зевок. Твой выбор");
    expect(await expectStage(page, control, "ошибка")).toEqual(board);
    await page.getByRole("button", { name: "Играть дальше" }).click();
    await calm(page);
    await page.getByRole("button", { name: "Сдаться" }).click();
    await page.getByRole("button", { name: "Сдаться" }).click();
    await closeEnd(page);
    await expect(status(page)).toHaveText("ПоражениеПартия закончилась сдачей.");
    await settled(page);
    expect(await expectStage(page, control, "конец партии")).toEqual(board);
    // Самая длинная причина тоже помещается в карточку.
    const spare = await status(page).evaluate((node) => {
      node.lastElementChild!.textContent = "Пятьдесят ходов без взятий и ходов пешками.";
      const [card, text] = [node.closest(".stage-coach")!.getBoundingClientRect(), node.parentElement!];
      return { cut: text.scrollHeight - text.clientHeight, over: node.getBoundingClientRect().bottom - card.bottom };
    });
    expect(spare.cut).toBeLessThanOrEqual(0);
    expect(spare.over).toBeLessThanOrEqual(0);
  });
}

test("разговор без звука не пустой, а подписи говорят правду", async ({ page, isMobile }) => {
  await begin(page);
  if (isMobile) {
    await page.getByRole("button", { name: "Чат", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Спроси о своём ходе или о позиции на доске.");
    await page.getByRole("button", { name: "Закрыть" }).click();
  } else {
    await expect(page.getByRole("log"), "место разговора отдано ходам").toHaveCount(0);
  }
  await page.getByRole("button", { name: "Настройки партии" }).filter({ visible: true }).click();
  const voice = page.getByRole("switch", { name: "Голос и сообщения тренера" });
  await expect(voice).not.toBeChecked();
  await page.getByRole("button", { name: "Что такое «Голос и сообщения тренера»?" }).click();
  await expect(page.getByText("Если выключить, он молчит и отвечает, только когда спросишь")).toBeVisible();
});
