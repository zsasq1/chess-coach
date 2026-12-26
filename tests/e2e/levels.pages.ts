import { expect, test, type Page, type Route } from "@playwright/test";
import { backButton, bubble, face, fen, hidden, move, nextButton } from "./helpers";
import { currentPuzzle, mistake, solve } from "./puzzles";
import { expectStage, PHONES } from "./stage";
import type { NewPuzzle } from "@/lib/game/types";

// Подход — десять задач, и у каждой свои паузы.
test.slow();

const next = (page: Page) => page.getByRole("button", { name: "Следующая задача" });
const undo = (page: Page) => page.getByRole("button", { name: "Отменить" });
const moves = (page: Page) => page.getByTestId("moves").getByRole("listitem").getByRole("button");
/** На телефоне подпись короче: иначе она не встаёт в одну строку. */
const HIGHER = /^(Сразу на следующий уровень|Уровень выше)$/;
/** Тест уходит со страницы быстрее, чем браузер успевает сохранить. */
const saved = (page: Page) => page.waitForTimeout(400);

test("подбор уровня: подстраивается, переживает перезагрузку и ставит на уровень", async ({ page }) => {
  let engine = 0;
  page.on("request", (request) => {
    if (request.url().includes("/engine/")) engine++;
  });
  await page.goto("./puzzles/");
  await page.getByRole("button", { name: "Подобрать уровень" }).click();
  const go = page.getByRole("button", { name: "Дальше" });

  const ratings: number[] = [];
  const answer = async (right: boolean) => {
    ratings.push((await currentPuzzle(page)).rating);
    if (right) await solve(page);
    else await page.getByRole("button", { name: "Не знаю" }).click();
  };
  await answer(true);
  await go.click();
  await answer(false);
  await expect(bubble(page)).toContainText("Правильный ход");
  await go.click();
  await answer(true);
  await go.click();
  expect(ratings[0]).toBeGreaterThan(1050);
  expect(ratings[0]).toBeLessThan(1150);
  expect(ratings[1], "после верного ответа труднее").toBeGreaterThan(ratings[0] + 200);
  expect(ratings[2], "после ошибки легче").toBeLessThan(ratings[1] - 100);

  // Закрываем сайт посреди подбора.
  const fourth = await currentPuzzle(page);
  await saved(page);
  await page.goto("./puzzles/");
  await expect(bubble(page)).toContainText("сделано 3 из 8");
  await page.getByRole("button", { name: "Продолжить подбор" }).click();
  expect((await currentPuzzle(page)).id).toBe(fourth.id);

  // В подборе одна попытка: неверный ход сразу показывает решение.
  await mistake(page);
  await expect(bubble(page)).toContainText("Правильный ход");
  expect(engine, "тренер здесь не отвечает, и движок не нужен").toBe(0);
  await go.click();
  for (const right of [true, true, false]) {
    await answer(right);
    await go.click();
  }
  await answer(true);
  await page.getByRole("button", { name: "Узнать уровень" }).click();
  await expect(page.getByTestId("level-scene")).toContainText("Решено 5 из 8");
  const rank = await page.getByTestId("level-scene").getByRole("heading").innerText();
  await page.getByRole("button", { name: "Решать", exact: true }).click();
  await expect(page.getByRole("heading", { name: rank })).toBeVisible();
  await currentPuzzle(page);
  await saved(page);

  await page.goto("./puzzles/");
  await expect(page.getByRole("button", { name: /^Новичок, уровень 1: открыт/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Гроссмейстер, уровень 5: закрыт/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Подобрать уровень заново" })).toBeVisible();
});

test("уровень: 8 из 10, продолжение после перезагрузки, следующий открыт", async ({ page }) => {
  await page.goto("./puzzles/");
  await page.getByRole("button", { name: "Пропустить" }).click();
  await expect(page.getByRole("heading", { name: "Третий разряд" })).toBeVisible();
  await page.getByRole("button", { name: "Третий разряд, уровень 2: закрыт" }).click();
  await expect(page.getByRole("button", { name: "Пока закрыт" })).toBeDisabled();
  await page.getByRole("button", { name: "Третий разряд, уровень 1: открыт" }).click();
  await page.getByRole("button", { name: "Решать", exact: true }).click();

  // Ошибка и подсказка: обе задачи не считаются. Лицо при этом не меняется.
  await mistake(page);
  await expect(bubble(page)).toContainText("Не совсем");
  await expect(face(page)).toHaveAttribute("data-mood", "calm");
  await undo(page).click();
  await solve(page);
  await expect(bubble(page)).toContainText("Теперь правильно!");
  await next(page).click();
  await currentPuzzle(page);
  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(bubble(page)).toContainText("Присмотрись к одной фигуре");

  // Перезагрузка возвращает ту же задачу и не прощает подсказку.
  const second = await fen(page);
  await saved(page);
  await page.reload();
  await expect(bubble(page)).toContainText("Продолжаем: задача 2 из 10");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", second!);
  await solve(page);
  await expect(bubble(page)).toContainText("Теперь правильно!");
  await expect(page.getByRole("img", { name: "Сделано 2 из 10, с первой попытки 0" })).toBeVisible();

  for (let right = 1; right <= 8; right++) {
    await next(page).click();
    const { theme } = await currentPuzzle(page);
    expect(theme).toBeTruthy();
    await solve(page);
    await expect(bubble(page)).toContainText("Верно!");
    await expect(page.getByRole("img", { name: `Сделано ${right + 2} из 10, с первой попытки ${right}` })).toBeVisible();
    await expect(face(page)).toHaveAttribute("data-mood", right % 3 === 0 ? "good_move" : "calm");
    await expect(page.getByRole("button", { name: HIGHER })).toHaveCount(right >= 5 && right < 8 ? 1 : 0);
  }
  await page.getByRole("button", { name: "Итог подхода" }).click();
  await expect(page.getByTestId("run-score")).toHaveText("8 из 10");
  await expect(page.getByText("Награда: конь")).toBeVisible();
  await expect(face(page)).toHaveAttribute("data-mood", "champion");
  await saved(page);

  await page.goto("./puzzles/");
  await expect(page.getByRole("button", { name: "Третий разряд, уровень 1: пройден, 8 из 10" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Третий разряд, уровень 2: открыт" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Третий разряд, уровень 3: закрыт" })).toBeVisible();
});

/** Открывает задачу первого уровня. */
async function start(page: Page): Promise<string> {
  await page.goto("./puzzles/");
  await page.getByRole("button", { name: "Пропустить" }).click();
  await page.getByRole("button", { name: "Решать", exact: true }).click();
  await currentPuzzle(page);
  return (await fen(page))!;
}
const score = (page: Page, first: number) => page.getByRole("img", { name: `Сделано 1 из 10, с первой попытки ${first}` });

test("ошибка: тренер сразу отвечает на доске, а ход возвращает ученик", async ({ page }) => {
  const position = await start(page);
  const board = page.getByTestId("board");
  await expect(undo(page)).toBeDisabled();
  await mistake(page);
  await expect(bubble(page)).toContainText("Не совсем. Смотри, что я отвечу.");
  const wrong = (await fen(page))!;
  await expect(moves(page)).toHaveCount(3);
  await expect(bubble(page)).toContainText(/Не совсем\. (?!Смотри).*(мой ответ|я|меня)/i);
  const answered = (await fen(page))!;
  expect(answered.split(" ")[1], "снова ход ученика").toBe(position.split(" ")[1]);

  // Ответ стоит, пока ход не отменят, и ходить дальше нельзя.
  await page.waitForTimeout(1500);
  await mistake(page, position);
  await expect(board).toHaveAttribute("data-fen", answered);

  // Просмотр: назад до задачи и обратно.
  await backButton(page).click();
  await expect(board).toHaveAttribute("data-fen", wrong);
  await moves(page).first().click();
  await expect(board).toHaveAttribute("data-fen", position);
  await mistake(page, position);
  await expect(board, "в просмотре ходить нельзя").toHaveAttribute("data-fen", position);
  await backButton(page).click();
  await expect(backButton(page)).toBeDisabled();
  await nextButton(page).click();
  await page.getByRole("button", { name: "К задаче" }).click();
  await expect(board).toHaveAttribute("data-fen", answered);

  await undo(page).click();
  await expect(board).toHaveAttribute("data-fen", position);
  await expect(moves(page)).toHaveCount(1);
  await expect(undo(page)).toBeDisabled();
  await solve(page);
  await expect(bubble(page)).toContainText("Теперь правильно!");
  await expect(score(page, 0)).toBeVisible();
});

test("подсказка и решение сами возвращают неверный ход", async ({ page }) => {
  const position = await start(page);
  await mistake(page);
  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(bubble(page)).toContainText("Присмотрись к одной фигуре");
  // Ответ тренера, который уже готовился, на доску не попадает.
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position);
  await mistake(page);
  await expect(moves(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Решение" }).click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position);
  await expect(bubble(page)).toContainText("Правильный ход");
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(1);
  await solve(page);
  await expect(score(page, 0)).toBeVisible();
});

for (const [trouble, block] of [["не загрузился", (route: Route) => route.abort()], ["завис", () => undefined]] as const) {
  test(`движок ${trouble}: неверный ход возвращается сам`, async ({ page }) => {
    await page.route("**/engine/**", block);
    const position = await start(page);
    await mistake(page);
    await expect(bubble(page)).toContainText("Подумай, чем соперник ответит на этот ход");
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position);
    await solve(page);
    await expect(bubble(page)).toContainText("Теперь правильно!");
    await expect(score(page, 0)).toBeVisible();
  });
}

test("слишком легко: после пяти подряд можно сразу уйти на уровень выше", async ({ page }) => {
  await page.goto("./puzzles/");
  await page.getByRole("button", { name: "Пропустить" }).click();
  await page.getByRole("button", { name: "Новичок, уровень 5: открыт" }).click();
  await page.getByRole("button", { name: "Решать", exact: true }).click();
  for (let i = 0; i < 5; i++) {
    if (i) await next(page).click();
    await solve(page);
    await expect(next(page)).toBeVisible();
  }
  await page.getByRole("button", { name: HIGHER }).click();
  await expect(page.getByRole("heading", { name: "Четвёртый разряд" })).toBeVisible();
  expect((await currentPuzzle(page)).rating).toBeGreaterThanOrEqual(800);
});

/** Кладёт в браузер задачи из партий ученика. Страница с задачами уже открыта: базу создаёт она. */
const putMistakes = (page: Page, puzzles: (Pick<NewPuzzle, "fen" | "solution" | "played" | "note"> & { stage?: number })[]) =>
  page.evaluate(
    (puzzles) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("chess-coach", 1);
        request.onsuccess = () => {
          const transaction = request.result.transaction("puzzles", "readwrite");
          for (const [day, puzzle] of puzzles.entries()) {
            transaction.objectStore("puzzles").put({ gameId: "test", accepted: [], stage: 1, dueAt: `2020-01-0${day + 1}T00:00:00.000Z`, ...puzzle });
          }
          transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
          transaction.onabort = () => reject(transaction.error);
        };
      }),
    puzzles,
  );

test("задачи из своих ошибок: число на сегодня и вход с того же экрана", async ({ page }) => {
  await page.goto("./puzzles/");
  await expect(page.getByText("Появятся после партий")).toBeVisible();
  await putMistakes(page, [{
    fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4", solution: ["h5f7"], played: "Nf3", note: "В этой позиции был мат в 1 ход.", stage: 0,
  }]);
  await page.reload();
  await expect(page.getByText("На сегодня: 1")).toBeVisible();
  await page.getByRole("link", { name: /Задачи из твоих ошибок/ }).click();
  await expect(bubble(page)).toHaveText("Найди ход сильнее. В партии был ход ♞f3. В этой позиции был мат в 1 ход.");
  await move(page, "h5", "f7", "puzzle");
  await expect(bubble(page)).toContainText("Верно! Это мат!");
  await expect(bubble(page)).toContainText("Задача вернётся завтра");
  await page.getByRole("button", { name: "Закончить" }).click();
  await expect(bubble(page)).toContainText("На сегодня всё решено");
  await page.getByRole("link", { name: "Решать по уровням" }).click();
  await expect(page.getByText("На сегодня всё решено")).toBeVisible();
});

/** Позиции и пояснения из настоящих партий: одно предложение, длинное и самое длинное. Ходы разные, чтобы реплики после решения тоже были разной длины. */
const FROM_GAMES = [
  { fen: "r1bqkbr1/ppp2pp1/3p1n1p/n3p3/2B1P3/3P1N2/1PP2PPP/RNBQ1RK1 w q - 0 8", solution: ["a1a5"], played: "Nxe5", note: "Выгоднее было забрать другую фигуру соперника. Конь e5 попадает под бой: соперник может забрать его пешкой.", says: "Выгоднее было забрать другую фигуру соперника." },
  { fen: "rnb2b1r/pp1k2p1/1n5p/2P1p1N1/2q1P2P/PP3P2/2PK2P1/RNB2B1R b - - 0 12", solution: ["c4d4"], played: "Ke8", note: "Ферзь c4 под боем, и этот ход его не спасает: соперник может взять его пешкой.", says: "Ферзь c4 под боем, и этот ход его не спасает: соперник может взять его пешкой." },
  { fen: "r1n2b1r/pp1nk3/q3b1p1/1PPNp2p/P3P1PP/4KP2/2P1B2R/RNB5 b - - 1 24", solution: ["e6d5"], played: "Qxa4+", note: "Соперник может ответить: слон b5 с шахом. Откроется линия, и под боем окажутся ферзь d8 и ладья h8. Здесь можно было выиграть ферзя.", says: "Соперник может ответить: слон b5 с шахом. Откроется линия, и под боем окажутся ферзь d8 и ладья h8." },
];

for (const { width, height, control } of [...PHONES, { width: 393, height: 852, control: 56 }]) {
  test(`твои ошибки на телефоне ${width}×${height}: просьба, ход и пояснение видны целиком, срок после решения тоже`, async ({ page }, info) => {
    test.skip(info.project.name !== "iphone", "Только для телефона");
    await page.setViewportSize({ width, height });
    await page.goto("./puzzles/");
    await expect(page.getByText("Появятся после партий")).toBeVisible();
    await putMistakes(page, FROM_GAMES.map(({ fen, solution, played, note }) => ({ fen, solution, played, note })));
    await page.goto("./puzzles/?view=mistakes");
    let place: number[] | null = null;
    for (const [i, { fen, solution: [answer], says }] of FROM_GAMES.entries()) {
      await expect(page.getByTestId("board")).toHaveAttribute("data-fen", fen);
      await expect(bubble(page)).toHaveText(/^Найди ход сильнее\. В\sпартии был ход \S+\. /);
      expect((await bubble(page).innerText()).endsWith(says), "одно предложение пояснения").toBe(true);
      expect(await hidden(page), `задание ${i}: видно целиком`).toBe(0);
      const board = await expectStage(page, control, `задание ${i}`);
      expect(board).toEqual((place ??= board));
      // Второе задание решаем с подсказкой: реплика тогда длиннее.
      if (i === 1) await page.getByRole("button", { name: "Подсказка" }).click();
      await move(page, answer.slice(0, 2), answer.slice(2, 4), "puzzle");
      await expect(bubble(page)).toContainText(i === 1 ? "Задача скоро вернётся, чтобы закрепить." : "Задача вернётся через 3 дня.");
      expect(await hidden(page), `решено ${i}: срок виден`).toBe(0);
      expect(await expectStage(page, control, `решено ${i}`)).toEqual(place);
      if (i < 2) await next(page).click();
    }
  });
}

for (const { width, height, control } of PHONES) {
  test(`экран задачи на телефоне ${width}×${height}: ровные промежутки, крупные кнопки, доска на месте`, async ({ page }, info) => {
    test.skip(info.project.name !== "iphone", "Только для телефона");
    await page.setViewportSize({ width, height });
    await page.goto("./puzzles/");
    await page.getByRole("button", { name: "Пропустить" }).click();
    await expect(page.getByRole("button", { name: "Решать", exact: true })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Решать", exact: true }).click();

    await currentPuzzle(page);
    const before = await expectStage(page, control, "новая задача");
    expect(before, "доска во всю ширину").toEqual([0, before[1], width]);
    await page.getByRole("button", { name: "Подсказка" }).click();
    expect(await expectStage(page, control, "подсказка")).toEqual(before);
    await mistake(page);
    await expect(bubble(page)).toContainText("Смотри, что я отвечу.");
    expect(await expectStage(page, control, "ошибка")).toEqual(before);
    await expect(moves(page)).toHaveCount(3);
    expect(await expectStage(page, control, "ответ тренера")).toEqual(before);
    await backButton(page).click();
    expect(await expectStage(page, control, "просмотр")).toEqual(before);
    await page.getByRole("button", { name: "К задаче" }).click();
    await undo(page).click();
    await solve(page);
    await expect(next(page)).toBeVisible();
    expect(await expectStage(page, control, "решено")).toEqual(before);
    await expect(bubble(page)).toBeInViewport({ ratio: 1 });

    // Пять подряд: под доской две кнопки, а реплика самая длинная.
    for (let i = 0; i < 5; i++) {
      await next(page).click();
      await solve(page);
      await expect(next(page)).toBeVisible();
    }
    await expect(page.getByRole("button", { name: HIGHER })).toBeVisible();
    await expect(bubble(page)).toContainText("Слишком легко?");
    expect(await expectStage(page, control, "предложение уровня выше")).toEqual(before);
  });

  test(`итоги на телефоне ${width}×${height}: ровные промежутки и крупные кнопки`, async ({ page }, info) => {
    test.skip(info.project.name !== "iphone", "Только для телефона");
    await page.setViewportSize({ width, height });
    await page.goto("./puzzles/");
    await page.getByRole("button", { name: "Подобрать уровень" }).click();
    for (let i = 1; i <= 8; i++) {
      await currentPuzzle(page);
      if (i === 1) await expectStage(page, control, "подбор");
      await page.getByRole("button", { name: "Не знаю" }).click();
      if (i === 1) await expectStage(page, control, "подбор, ответ");
      await page.getByRole("button", { name: i < 8 ? "Дальше" : "Узнать уровень" }).click();
    }
    await expect(page.getByTestId("level-scene")).toBeVisible();
    await expectStage(page, control, "уровень подобран");
  });
}
