import { expect, test } from "@playwright/test";
import { askCoach, backButton, bubble, face, fake, fen, gameEnd, loadGame, login, move, myTurn, nextButton, resign, startGame, undoButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await fake("ok");
  await login(page);
});

test("партия: ход, зевок, возврат, подсказки, чат, сдача, разбор", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));

  await startGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await myTurn(page);
  await expect(bubble(page)).toContainText("Живой тренер: хороший ход");

  // Чёрные подставили ферзя на g5, но белые отдают своего на a6.
  await page.waitForTimeout(500);
  await loadGame(page, "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R b KQkq - 3 3", ["Qg5"]);
  await page.reload();
  await myTurn(page);
  const before = await fen(page);
  await move(page, "e2", "a6");
  await expect(page.getByRole("button", { name: "Играть дальше" })).toBeVisible();
  await expect(bubble(page)).toContainText("Зевок");
  await expect(bubble(page)).toContainText("подожди, тут опасно");
  await expect(face(page)).toHaveAttribute("data-mood", "blunder");
  await expect(page.getByTestId("board"), "тренер сразу ответил, и решает ученик").toHaveAttribute("data-fen", / w /);
  await expect(page.getByRole("button", { name: "Играть дальше" })).toBeVisible();
  // Вопрос об ошибке сохранён на сервере и переживает перезагрузку.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole("button", { name: "Играть дальше" })).toBeVisible();
  await undoButton(page).click();
  await myTurn(page);
  expect(await fen(page)).toBe(before);

  // Три ступени подсказок. Лицо при этом не мелькает: недавно уже была эмоция.
  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(face(page)).toHaveAttribute("data-mood", "calm");
  await page.getByRole("button", { name: "Какая фигура?" }).click();
  await expect(bubble(page)).toContainText("Присмотрись к одной фигуре");
  await page.getByRole("button", { name: "Показать ход" }).click();
  await expect(bubble(page)).toContainText("Лучший ход здесь");
  await expect(face(page)).toHaveAttribute("data-mood", "calm");

  // Вопрос тренеру: ход проверяет движок в браузере.
  await askCoach(page, "Почему не конь c3?");
  await expect(bubble(page)).toContainText("Конь c3 — отличная мысль");
  const seen = await (await fetch(`${process.env.FAKE_URL}/seen`)).json();
  expect(seen.at(-1).tools[0]).toContain("Ход конь c3");

  // Партия сохранилась: после перезагрузки она на месте.
  const position = await fen(page);
  await page.waitForTimeout(500);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(position);

  await move(page, "f3", "g5");
  await myTurn(page);
  await resign(page);
  await (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(page.getByRole("heading", { name: "Отчёт о партии" })).toBeVisible();
  await expect(bubble(page)).toContainText("Дебют получился уверенным");

  // Зевок стал задачей, хотя ход вернули.
  await page.goto("/puzzles?view=mistakes");
  await expect(bubble(page)).toContainText("Найди ход сильнее. В партии был ход");
  expect(problems).toEqual([]);
});

test("игра чёрными: тренер ходит первым", async ({ page }) => {
  await startGame(page, "Чёрные");
  await myTurn(page, "b");
  await expect(bubble(page)).toContainText("Живой тренер");
  await move(page, "e7", "e6");
  await myTurn(page, "b");
});

test("длинная партия помещается на экран", async ({ page }) => {
  const speech = "Длинная реплика тренера занимает много строк, но доска остаётся на месте. ".repeat(6);
  await loadGame(page, undefined, "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O h3 h6 Re1 a6".split(" "), speech);
  await page.goto("/");
  await myTurn(page);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await fits()).toBe(true);
  await expect(bubble(page)).toContainText("Длинная реплика");
  for (const part of [bubble(page), page.getByTestId("board"), page.getByRole("button", { name: "Подсказка" })]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }

  // Прошлые ходы листаются кнопками, ходить в это время нельзя.
  const now = await fen(page);
  await backButton(page).click();
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", now!);
  await nextButton(page).click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", now!);
  await resign(page);
  await (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(page.getByRole("heading", { name: "Отчёт о партии" })).toBeVisible();
  expect(await fits()).toBe(true);
});
