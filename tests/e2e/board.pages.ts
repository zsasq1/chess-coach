import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { Chess, type Move } from "chess.js";
import { jumpsFrom, shortestPath, SQUARES, type MoveTask } from "@/lib/training/board";
import { bubble, fen, settled } from "./helpers";
import { expectStage, PHONES } from "./stage";

type Name = "Найди поле" | "Путь коня" | "Прочитай ход";
const PIECES: Record<string, string> = { q: "ферзь", r: "ладья", b: "слон", n: "конь" };

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const card = (page: Page, name: Name) => page.getByRole("list", { name: "Упражнения" }).getByRole("button", { name: new RegExp(name) });
const task = (page: Page) => page.getByTestId("task");
const named = (page: Page) => task(page).innerText();
const result = (page: Page) => page.getByTestId("run-result");

/** Касание, как у человека: click при заминке сам прокручивает страницу. */
async function press(page: Page, square: string, times = 1): Promise<void> {
  const box = (await page.locator(`#trainer-square-${square}`).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  for (let i = 0; i < times; i++) await (test.info().project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

/** До этого нажатия не считаются: палец мог ещё не уйти с карточки. */
const ready = (page: Page) => expect(button(page, "Подсказка")).toBeEnabled();

async function open(page: Page, name: Name): Promise<void> {
  await page.goto("./lessons/board/");
  await card(page, name).click();
  await ready(page);
}

/** Находит поля до конца подхода. */
async function findAll(page: Page, from = 0): Promise<void> {
  for (let i = from; i < 20; i++) {
    await expect(page.getByText(`${i + 1} из 20`)).toBeVisible();
    await press(page, await named(page));
  }
  await expect(result(page)).toBeVisible();
}

const wrongSquare = (right: string) => (right[0] === "a" ? "b" : "a") + right[1];

const knight = async (page: Page) => {
  const position = (await fen(page))!;
  return new Chess(position, { skipValidation: true }).findPiece({ type: "n", color: position.includes("N") ? "w" : "b" })[0] as string;
};

/** Ведёт коня к цели самым коротким путём. */
async function lead(page: Page): Promise<void> {
  const goal = await named(page);
  for (const square of shortestPath(await knight(page), goal).slice(1)) {
    await press(page, square);
    await expect.poll(() => knight(page)).toBe(square);
  }
}

/** Прыжок туда и обратно, а потом коротким путём: два лишних прыжка. */
async function leadLong(page: Page): Promise<void> {
  const [start, goal] = [await knight(page), await named(page)];
  const aside = jumpsFrom(start).find((square) => square !== goal)!;
  for (const square of [aside, start]) {
    await press(page, square);
    await expect.poll(() => knight(page)).toBe(square);
  }
  await lead(page);
}

const TASKS = Object.values(JSON.parse(readFileSync("data/board-moves.json", "utf8")) as Record<string, Record<string, MoveTask[]>>).flatMap((kinds) => Object.values(kinds).flat());
const SANS = new Map(TASKS.map((task) => [task.fen, task.san]));

/** Ход, который назвал тренер. Ждёт, пока прошлый уйдёт с доски. */
async function asked(page: Page): Promise<Move> {
  await expect.poll(async () => SANS.has((await fen(page))!)).toBe(true);
  const position = (await fen(page))!;
  return new Chess(position).move(SANS.get(position)!);
}

async function make(page: Page, { from, to, promotion }: Pick<Move, "from" | "to" | "promotion">, as = promotion): Promise<void> {
  await press(page, from);
  await press(page, to);
  if (as) await button(page, PIECES[as]).click();
}

async function readAll(page: Page, from = 0): Promise<void> {
  for (let i = from; i < 10; i++) {
    await expect(page.getByText(`${i + 1} из 10`)).toBeVisible();
    await make(page, await asked(page));
  }
  await expect(result(page)).toBeVisible();
}

test("найди поле: ошибка, итог, рекорд после перезагрузки, движок не нужен", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => /\/engine\//.test(request.url()) && problems.push(request.url()));
  await open(page, "Найди поле");
  await expect(page).toHaveURL(/step=find/);

  const right = await named(page);
  const wrong = wrongSquare(right);
  await press(page, wrong);
  await expect(bubble(page)).toContainText(`Это ${wrong}: цифра верная, а буква другая.`);
  await expect(task(page)).toHaveText(right);
  await expect(page.getByText("1 из 20")).toBeVisible();
  await findAll(page);
  await expect(result(page)).toContainText("1 ошибка");
  await expect(bubble(page)).toContainText("Первый результат есть");

  await page.goto("./lessons/board/");
  await expect(card(page, "Найди поле")).toContainText("Лучший результат: 1 ошибка, ");
  await card(page, "Найди поле").click();
  await ready(page);
  await findAll(page);
  await expect(result(page)).toContainText("Новый рекорд");
  await expect(result(page)).toContainText("без ошибок");
  await expect(bubble(page)).toContainText("Прежний был такой: 1 ошибка, ");

  // Ещё раз, теперь хуже: рекорд остаётся.
  await button(page, "Ещё раз").click();
  await ready(page);
  await button(page, "Подсказка").click();
  await expect(bubble(page)).toContainText(`вертикаль ${(await named(page))[0]} встречает`);
  await findAll(page);
  await expect(result(page)).toContainText("1 ошибка");
  await expect(bubble(page)).toContainText("Рекорд пока прежний: без ошибок, ");
  await page.getByRole("link", { name: "Все упражнения" }).last().click();
  await expect(card(page, "Найди поле")).toBeVisible();
  await page.reload();
  await expect(card(page, "Найди поле")).toContainText("Лучший результат: без ошибок, ");
  await page.goto("./lessons/");
  await expect(page.getByRole("link", { name: /Тренажёр доски/ })).toContainText("Пройдено упражнений: 1 из 3");
  expect(problems).toEqual([]);
});

test("двойные и быстрые нажатия не портят подход, а скрытая вкладка не тратит время", async ({ page }) => {
  // Часы стоят: между касаниями не проходит ни миллисекунды, как бы медленно ни работал компьютер.
  await page.clock.install();
  // Доска уже загружена, дальше время идёт только по команде.
  await open(page, "Найди поле");
  await page.goBack();
  await expect(card(page, "Найди поле")).toBeVisible();
  await page.clock.pauseAt(Date.now() + 3_600_000);
  await card(page, "Найди поле").click();
  await expect(page.getByTestId("board")).toBeVisible();

  // Экран только что открылся: касание, которое целилось в карточку, не ответ.
  await press(page, wrongSquare(await named(page)));
  await expect(bubble(page)).toContainText("Нажми на это поле.");
  await page.clock.runFor(500);
  await ready(page);

  // Дважды мимо — одна ошибка.
  const first = await named(page);
  await press(page, wrongSquare(first), 2);
  await expect(bubble(page)).toContainText("цифра верная");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.runFor(60_000);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  for (let i = 0; i < 20; i++) {
    await expect(page.getByText(`${i + 1} из 20`)).toBeVisible();
    await page.clock.runFor(2_000);
    await press(page, await named(page), 2);
  }
  await page.clock.runFor(1_000);
  await expect(result(page)).toContainText("1 ошибка");
  await expect(result(page)).toContainText("40 с");
});

test("путь коня: прыжки, ошибка, подсказка, отмена, длинный путь и угол в угол", async ({ page }) => {
  await open(page, "Путь коня");
  const [start, goal] = [await knight(page), await named(page)];

  const wrong = SQUARES.find((square) => square !== start && square !== goal && !jumpsFrom(start).includes(square))!;
  await press(page, wrong);
  await expect(bubble(page)).toContainText(`На ${wrong} конь отсюда не прыгнет`);
  expect(await knight(page)).toBe(start);
  await expect(button(page, "Отменить")).toBeDisabled();

  await button(page, "Подсказка").click();
  await expect(bubble(page)).toContainText("Отсюда 2 прыжка. Начни с ");
  const via = (await bubble(page).innerText()).match(/Начни с (..)\./)![1];
  /** Конь доехал и стоит на поле: только тогда его можно взять. */
  const landed = async (square: string) => {
    await expect(page.locator(`#trainer-square-${square} [data-piece]`)).toBeVisible();
    expect(await knight(page)).toBe(square);
  };
  await press(page, via);
  await landed(via);
  await button(page, "Отменить").click();
  await landed(start);

  // Перетаскивание работает так же, как нажатие, и неверный прыжок тоже возвращает.
  const drag = async (from: string, to: string) => {
    const [a, b] = await Promise.all([from, to].map((square) => page.locator(`#trainer-square-${square}`).boundingBox()));
    await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
    await page.mouse.down();
    await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 6 });
    // Поле под фигурой обведено белым: доска поняла, куда её несут.
    await expect(page.locator(`#trainer-square-${to}`)).toHaveCSS("box-shadow", /255, 255, 255/);
    await page.mouse.up();
    // Библиотека перетаскивания ещё 50 мс не пропускает нажатия. Ждём по часам самой страницы: её таймеры сработают по порядку.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  };
  await drag(start, wrong);
  await expect(bubble(page)).toContainText(`На ${wrong} конь отсюда не прыгнет`);
  expect(await knight(page)).toBe(start);
  await drag(start, via);
  await landed(via);
  await press(page, goal);
  await expect(bubble(page)).toContainText("Отлично! Самый короткий путь.");
  await expect(page.getByText("2 из 8")).toBeVisible();
  // Следующее задание начинается там, где закончилось прошлое.
  expect(await knight(page)).toBe(goal);

  await leadLong(page);
  await expect(bubble(page)).toContainText(/Есть! Но можно быстрее: за 2 прыжка, а не за\s4\./);
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(2);
  await expect(page.getByText("2 из 8")).toBeVisible();
  await button(page, "Дальше").click();
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(0);
  await ready(page);
  for (let i = 3; i < 8; i++) {
    await expect(page.getByText(`${i} из 8`)).toBeVisible();
    await lead(page);
  }

  await expect(page.getByText("8 из 8")).toBeVisible();
  const corners = [await knight(page), await named(page)];
  expect(["a1h8", "h8a1", "a8h1", "h1a8"]).toContain(corners.join(""));
  await leadLong(page);
  await expect(bubble(page)).toContainText(/за 6 прыжков, а не за\s8\./);
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(6);
  await button(page, "Итог").click();
  // Два неверных прыжка, подсказка и два длинных пути.
  await expect(result(page)).toContainText("5 ошибок");
  await expect(page.getByTestId("run-strip").locator(".bg-brass")).toHaveCount(3);
});

test("путь коня: двойные касания цели и кнопки «Дальше» ничего не портят", async ({ page }) => {
  await page.clock.install();
  await page.goto("./lessons/board/?step=knight");
  await expect(page.getByTestId("board")).toBeVisible();
  await page.clock.pauseAt(Date.now() + 3_600_000);
  await ready(page);
  const twice = async (squares: string[]) => {
    for (const square of squares) {
      await press(page, square, 2);
      await expect.poll(() => knight(page)).toBe(square);
      await page.clock.runFor(1_000);
    }
  };
  await twice(shortestPath(await knight(page), await named(page)).slice(1));
  await expect(page.getByText("2 из 8")).toBeVisible();
  const [start, goal] = [await knight(page), await named(page)];
  const aside = jumpsFrom(start).find((square) => square !== goal)!;
  await twice([aside, start, ...shortestPath(start, goal).slice(1)]);

  // Второе касание приходится на «Подсказку», которая встаёт на место «Дальше».
  const box = (await button(page, "Дальше").boundingBox())!;
  for (let i = 0; i < 2; i++) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText("3 из 8")).toBeVisible();
  await page.clock.runFor(1_000);
  await ready(page);
  await expect(bubble(page)).toContainText("Приведи сюда коня.");
  await expect(page.getByTestId("run-strip").locator(".bg-brass")).toHaveCount(1);
});

test("прочитай ход: за чёрных и без подписей, запись объясняется, результат отдельный", async ({ page }) => {
  await page.goto("./lessons/board/");
  await expect(card(page, "Прочитай ход")).toBeVisible();
  await page.getByText("Чёрные", { exact: true }).click();
  await page.getByRole("group", { name: "Буквы и цифры" }).getByText("Нет").click();
  await expect(page.getByRole("radio", { name: "Чёрные" })).toBeChecked();
  await card(page, "Прочитай ход").click();
  await ready(page);
  const board = page.getByTestId("board");
  // Снизу чёрные, а букв и цифр по краям нет.
  const [h8, a1] = await Promise.all(["h8", "a1"].map((square) => page.locator(`#trainer-square-${square}`).boundingBox()));
  expect(h8!.y).toBeGreaterThan(a1!.y);
  expect((await board.innerText()).trim()).toBe("");

  const move = await asked(page);
  expect(move.color).toBe("b");
  await expect(task(page)).toContainText(!move.san.startsWith("O") ? move.to : move.san);
  const wrong = new Chess(move.before).moves({ verbose: true }).find(({ san, promotion }) => san !== move.san && !promotion)!;
  await make(page, wrong);
  await expect(bubble(page)).toContainText(/Не совсем\. .*(ходит пешка|— это|рокировка)/);
  // Неверный ход не делается.
  await expect(board).toHaveAttribute("data-fen", move.before);
  await make(page, move);
  await expect(bubble(page)).toContainText("Верно!");
  await readAll(page, 1);
  await expect(result(page)).toContainText("1 ошибка");

  await page.goto("./lessons/board/");
  // Условия запомнились, а у других условий результата ещё нет.
  await expect(page.getByRole("radio", { name: "Чёрные" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Нет" })).toBeChecked();
  await expect(card(page, "Прочитай ход")).toContainText("Лучший результат: 1 ошибка");
  await page.getByText("Есть", { exact: true }).click();
  await expect(card(page, "Прочитай ход")).not.toContainText("Лучший результат");
  await page.getByText("Белые", { exact: true }).click();
  await card(page, "Прочитай ход").click();
  await ready(page);
  await expect(board).toHaveText(/8[\s\S]*h/);
  expect((await asked(page)).color).toBe("w");
});

test("сторона по умолчанию случайная и выпадает заново в каждом подходе", async ({ page }) => {
  await page.goto("./lessons/board/");
  await expect(page.getByRole("radio", { name: "Случайно" })).toBeChecked();
  const toss = (value: number) => page.evaluate((value) => void (Math.random = () => value), value);
  const near = async () => {
    const [low, high] = await Promise.all(["a1", "a8"].map((square) => page.locator(`#trainer-square-${square}`).boundingBox()));
    return low!.y > high!.y ? "белые" : "чёрные";
  };
  await toss(0.9);
  await card(page, "Найди поле").click();
  await ready(page);
  expect(await near()).toBe("чёрные");
  await toss(0.1);
  await press(page, wrongSquare(await named(page)));
  await button(page, "Сначала").click();
  await ready(page);
  expect(await near()).toBe("белые");
  await findAll(page);
  await page.getByRole("link", { name: "Все упражнения" }).last().click();
  await expect(card(page, "Найди поле")).toContainText("Лучший результат: без ошибок");
});

test("прочитай ход: не та фигура при превращении — ошибка", async ({ page }) => {
  await open(page, "Прочитай ход");
  for (;;) {
    const move = await asked(page);
    if (!move.promotion) {
      await make(page, move);
      // Превращение в подходе есть всегда, но место у него случайное.
      await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", move.before);
      continue;
    }
    await make(page, move, "b");
    await expect(bubble(page)).toContainText(`становится ${move.promotion === "n" ? "конём" : "ферзём"}`);
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", move.before);
    await make(page, move);
    await expect(bubble(page)).toContainText("Верно!");
    return;
  }
});

test("«Назад» возвращает к упражнениям, перезагрузка оставляет в упражнении", async ({ page }) => {
  await page.goto("./lessons/");
  await page.getByRole("link", { name: /Тренажёр доски/ }).click();
  await card(page, "Путь коня").click();
  await ready(page);
  await page.reload();
  await ready(page);
  await expect(page.getByRole("heading", { name: "Путь коня" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Тренажёр доски" })).toBeVisible();
  await expect(card(page, "Найди поле")).toBeVisible();
  await page.goto("./lessons/board/?step=nothing");
  await expect(card(page, "Найди поле")).toBeVisible();
});

for (const { width, height, control } of [...PHONES, { width: 1280, height: 800, control: 0 }]) {
  test(`упражнения помещаются на экран, и ничего не прыгает, ${width}×${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile !== control > 0, "Размер другого устройства");
    test.slow();
    await page.setViewportSize({ width, height });
    /** Место доски и названного поля: от реплики они не сдвигаются. */
    const places = async (state: string) => {
      await settled(page);
      if (isMobile) await expectStage(page, control, state);
      const spot = async (id: string) => {
        const box = (await page.getByTestId(id).boundingBox())!;
        return [box.x, box.y, box.height].map(Math.round);
      };
      const inner = await bubble(page).evaluate((node) => node.scrollHeight - node.clientHeight);
      expect(inner, `${state}: реплика прокручивается`).toBeLessThanOrEqual(0);
      return [await spot("board"), await spot("task")];
    };
    const ending = async (before: number[][], state: string) => {
      await settled(page);
      if (isMobile) await expectStage(page, control, state);
      const box = (await result(page).boundingBox())!;
      expect([box.x, box.y, box.height].map(Math.round), state).toEqual(before[0]);
    };

    await open(page, "Найди поле");
    let before = await places("найди поле");
    await press(page, wrongSquare(await named(page)));
    await expect(bubble(page)).toContainText("Это ");
    expect(await places("не то поле")).toEqual(before);
    await button(page, "Подсказка").click();
    expect(await places("подсказка")).toEqual(before);
    await findAll(page);
    await ending(before, "итог");

    await open(page, "Путь коня");
    before = await places("путь коня");
    const start = await knight(page);
    await press(page, SQUARES.find((square) => square !== start && !jumpsFrom(start).includes(square))!);
    await expect(bubble(page)).toContainText("не прыгнет");
    expect(await places("не тот прыжок")).toEqual(before);
    await leadLong(page);
    await expect(button(page, "Дальше")).toBeVisible();
    expect(await places("длинный путь")).toEqual(before);

    await open(page, "Прочитай ход");
    before = await places("прочитай ход");
    for (let i = 0; i < 10; i++) {
      await expect(page.getByText(`${i + 1} из 10`)).toBeVisible();
      const move = await asked(page);
      expect(await places(`ход ${move.san}`)).toEqual(before);
      await button(page, "Подсказка").click();
      expect(await places(`объяснение ${move.san}`)).toEqual(before);
      await make(page, move);
    }
    await expect(result(page)).toContainText("10 ошибок");
    await ending(before, "итог ходов");
  });
}
