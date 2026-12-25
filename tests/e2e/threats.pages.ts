import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import type { Threat } from "@/data/threats";
import { withTurn } from "@/lib/chess/tactics";
import { answerMistake, explainAnswer, explainMiss, explainThreat } from "@/lib/training/threatWords";
import { backButton, bubble, fen, settled } from "./helpers";
import { expectStage, PHONES } from "./stage";

const STEPS = [1, 2, 3, 4].map((step) => JSON.parse(readFileSync(`data/threats/step-${step}.json`, "utf8")) as Threat[]);
const first = (line: string) => line.split(" ")[0];

/** Позиция ученика и она же, если бы он пропустил ход. */
function open(threat: Threat) {
  const chess = new Chess(threat.fen);
  const setup = chess.move(threat.move);
  return { threat, fen: setup.after, passed: withTurn(setup.after, setup.color)!.fen(), main: threat.threats[0].split(" ")[1] };
}
const byPosition = new Map(STEPS.flat().map((threat) => [open(threat).passed, open(threat)]));

const next = (page: Page) => page.getByRole("button", { name: "Дальше", exact: true });
const undo = (page: Page) => page.getByRole("button", { name: "Отменить" });
const board = (page: Page) => page.getByTestId("board");
const arrows = (page: Page) => page.getByTestId("arrows").locator("path");
const moves = (page: Page) => page.getByTestId("moves").getByRole("listitem").getByRole("button");
const strip = (page: Page, solved: number) => page.getByRole("img", { name: `Решено ${solved} из 20` });
/** Тест уходит со страницы быстрее, чем браузер успевает сохранить. */
const saved = (page: Page) => page.waitForTimeout(400);

/** Ход нажатиями: на телефоне обычный click может прокрутить страницу. */
async function play(page: Page, uci: string, isMobile: boolean): Promise<void> {
  // Пока фигура едет, нажатие на неё считается нажатием на прежнее поле.
  await page.waitForTimeout(250);
  for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const box = (await page.locator(`#threat-square-${square}`).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
}

/** Ждёт, пока тренер сделает ход и позиция откроется для первого шага. */
async function current(page: Page) {
  await expect.poll(async () => byPosition.has((await fen(page))!)).toBe(true);
  return byPosition.get((await fen(page))!)!;
}

async function showThreat(page: Page, isMobile: boolean) {
  const task = await current(page);
  await play(page, task.main, isMobile);
  await expect(bubble(page)).toContainText("Верно! Я собирался");
  await expect(board(page)).toHaveAttribute("data-fen", task.fen);
  return task;
}

async function solve(page: Page, isMobile: boolean) {
  const task = await showThreat(page, isMobile);
  await play(page, first(task.threat.answers[0]), isMobile);
  await expect(next(page)).toBeVisible();
  return task;
}

async function start(page: Page, step = 1) {
  await page.goto("./lessons/threats/");
  await page.getByRole("button", { name: new RegExp(`^Ступень ${step},`) }).click();
  await page.getByRole("button", { name: /^(Начать|Продолжить)$/ }).click();
}

/** Прогресс, как если бы эти позиции уже были решены. */
async function seed(page: Page, solved: string[][]): Promise<void> {
  await page.goto("./lessons/threats/");
  await expect(page.getByRole("button", { name: "Начать" })).toBeEnabled();
  await page.evaluate(async (progress) => {
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("values", "readwrite");
    saving.objectStore("values").put(progress, "training-threats");
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, { solved });
}

test("от списка уроков до решения: угроза, ответ, следующая позиция и прогресс после перезагрузки", async ({ page, isMobile }) => {
  let engine = 0;
  let pictures = 0;
  page.on("request", (request) => {
    if (request.url().includes("/engine/")) engine++;
    if (/\/board\/\w+\.webp/.test(request.url())) pictures++;
  });
  await page.goto("./lessons/");
  await page.getByRole("link", { name: /Что задумал соперник/ }).click();
  await expect(page.getByRole("button", { name: /^Ступень 1,/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Начать" }).click();

  const task = await current(page);
  expect(task.threat.id, "сначала самая простая").toBe(STEPS[0][0].id);
  const [coach, side] = [task.passed.split(" ")[1], task.fen.split(" ")[1]].map((color) => (color === "w" ? "белыми" : "чёрными"));
  await expect(bubble(page)).toContainText(`Что я задумал? Представь, что твоего хода нет, и сходи за меня, ${coach}.`);
  await expect(page.getByText(`Ходи за соперника, ${coach}`)).toBeVisible();
  // Доска стоит со стороны ученика, даже когда ходят фигурами соперника.
  const corner = page.locator(`#threat-square-${side === "белыми" ? "a1" : "h8"}`);
  const [square, whole] = [(await corner.boundingBox())!, (await board(page).boundingBox())!];
  expect(Math.abs(square.x - whole.x) + Math.abs(square.y + square.height - whole.y - whole.height)).toBeLessThan(3);

  const loaded = pictures;
  await play(page, task.main, isMobile);
  await expect(bubble(page)).toContainText(`Верно! ${explainThreat(task.passed, task.threat.threats[0])} Теперь ответь: ходи ${side}.`);
  await expect(board(page), "ход за соперника вернулся").toHaveAttribute("data-fen", task.fen);
  await expect(arrows(page), "угроза осталась стрелкой").toHaveCount(1);
  await expect(page.getByText(`Ты играешь ${side}`)).toBeVisible();
  expect(pictures, "фигуры не грузятся заново и не мигают").toBe(loaded);

  // Подходит любой верный ответ, а не только лучший.
  const [answer, reply] = task.threat.answers.at(-1)!.split(" ");
  await play(page, answer, isMobile);
  await expect(bubble(page)).toContainText(`Верно! ${explainAnswer(task.fen, answer, task.passed, task.threat.threats[0], reply)}`);
  await expect(strip(page, 1)).toBeVisible();
  await next(page).click();
  expect((await current(page)).threat.id).toBe(STEPS[0][1].id);
  expect(engine, "движок здесь не нужен").toBe(0);

  await saved(page);
  await page.reload();
  expect((await current(page)).threat.id, "решённая не повторяется").toBe(STEPS[0][1].id);
  await page.goto("./lessons/threats/");
  await expect(page.getByRole("button", { name: /^Ступень 1,.* решено 1 из 20/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Продолжить" })).toBeVisible();
  await page.goto("./lessons/");
  await expect(page.getByRole("link", { name: /Что задумал соперник/ })).toContainText("Решено: 1");
});

test("ошибка на первом шаге: объяснение, ещё попытка, подсказка в два шага", async ({ page, isMobile }) => {
  await start(page);
  const { passed, fen: position, main, threat } = await current(page);
  const strong = [...threat.threats.map((line) => line.split(" ")[1]), ...threat.weaker];
  const wrong = new Chess(passed).moves({ verbose: true }).find(({ lan }) => !strong.includes(lan))!;
  await play(page, wrong.lan, isMobile);
  await expect(bubble(page)).toContainText(`Не совсем. ${explainMiss(passed, wrong.lan, false)}`);
  await expect(board(page), "ход возвращается сам").toHaveAttribute("data-fen", passed);
  await expect(moves(page), "ход за соперника в запись партии не попадает").toHaveCount(1);

  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(bubble(page)).toContainText(new RegExp(`Присмотрись к моей фигуре: это .* на ${main.slice(0, 2)}\\.`));
  await expect(arrows(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Решение" }).click();
  await expect(bubble(page)).toContainText("Моя угроза: ");
  await expect(arrows(page)).toHaveCount(1);
  await play(page, main, isMobile);
  await expect(board(page)).toHaveAttribute("data-fen", position);

  await play(page, first(threat.answers[0]), isMobile);
  await expect(bubble(page)).toContainText("Теперь правильно!");
  await expect(strip(page, 0), "с ошибкой не засчитывается").toBeVisible();
});

test("ошибка на втором шаге: тренер отвечает на доске, ход возвращает ученик", async ({ page, isMobile }) => {
  await start(page, 2);
  const { fen: position, threat } = await showThreat(page, isMobile);
  const mistake = threat.mistakes[0];
  const { reply, notes } = answerMistake(position, first(mistake), mistake.slice(5));
  await play(page, first(mistake), isMobile);
  await expect(bubble(page)).toContainText(`Не совсем. ${notes.slice(0, 2).join(" ")}`);
  await expect(board(page)).toHaveAttribute("data-fen", reply.after);
  await expect(moves(page)).toHaveCount(3);

  // Просмотр: назад до хода тренера, а ходить в нём нельзя.
  await backButton(page).click();
  await expect(board(page)).toHaveAttribute("data-fen", reply.before);
  await moves(page).first().click();
  await expect(board(page)).toHaveAttribute("data-fen", position);
  await play(page, first(threat.answers[0]), isMobile);
  await expect(board(page)).toHaveAttribute("data-fen", position);
  await page.getByRole("button", { name: "К заданию" }).click();
  await expect(board(page)).toHaveAttribute("data-fen", reply.after);

  await undo(page).click();
  await expect(bubble(page)).toContainText("Попробуй ещё раз. Моя угроза: ");
  await expect(arrows(page), "угроза снова видна").toHaveCount(1);
  await page.getByRole("button", { name: "Подсказка" }).click();
  await expect(bubble(page)).toContainText(`Присмотрись к своей фигуре: это`);
  await page.getByRole("button", { name: "Решение" }).click();
  await expect(bubble(page)).toContainText("Хороший ответ: ");
  await expect(arrows(page)).toHaveCount(2);
  await play(page, first(threat.answers[0]), isMobile);
  await expect(bubble(page)).toContainText("Теперь правильно!");
});

test("ход почти такой же силы ошибкой не считается", async ({ page, isMobile }) => {
  const step = STEPS.findIndex((list) => list.some(({ weaker, passable }) => weaker.length && passable.length));
  const special = STEPS[step].find(({ weaker, passable }) => weaker.length && passable.length)!;
  await seed(page, STEPS.map((list) => list.filter(({ id }) => id !== special.id).map(({ id }) => id)));
  await page.goto(`./lessons/threats/?step=${step + 1}`);
  const { passed, fen: position, main } = await current(page);
  await play(page, special.weaker[0], isMobile);
  await expect(bubble(page)).toContainText("Почти! Так мне тоже было бы хорошо");
  await expect(board(page)).toHaveAttribute("data-fen", passed);
  await play(page, main, isMobile);
  await expect(board(page)).toHaveAttribute("data-fen", position);
  await play(page, special.passable[0], isMobile);
  await expect(bubble(page)).toContainText("Почти! Так можно");
  await expect(board(page)).toHaveAttribute("data-fen", position);
  await play(page, first(special.answers[0]), isMobile);
  await expect(bubble(page)).toContainText("Верно!");
});

test("позиция с ошибкой возвращается в конце, а пройденная ступень ведёт к следующей", async ({ page, isMobile }) => {
  const list = STEPS[0].map(({ id }) => id);
  // Осталось две позиции: до пройденной ступени не хватает одной.
  await seed(page, [[...list.slice(2, 21)], [], [], []]);
  await page.goto("./lessons/threats/?step=1");
  const failed = await showThreat(page, isMobile);
  await play(page, first(failed.threat.mistakes[0]), isMobile);
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await play(page, first(failed.threat.answers[0]), isMobile);
  await next(page).click();
  const passed = await solve(page, isMobile);
  expect(passed.threat.id).not.toBe(failed.threat.id);
  await next(page).click();
  await expect(bubble(page)).toContainText("Ступень 1 пройдена! Дальше угрозы труднее.");
  await expect(page.getByRole("link", { name: "Ступень 2" })).toBeVisible();

  // Всё, кроме одной, решено: остаётся только она.
  await saved(page);
  await seed(page, [list.slice(1), [], [], []]);
  await page.goto("./lessons/threats/?step=1");
  const last = await showThreat(page, isMobile);
  await page.getByRole("button", { name: "Решение" }).click();
  await play(page, first(last.threat.answers[0]), isMobile);
  await next(page).click();
  await page.getByRole("button", { name: "Решить позиции с ошибками" }).click();
  expect((await solve(page, isMobile)).threat.id).toBe(last.threat.id);
  await next(page).click();
  await page.getByRole("link", { name: "Ступень 2" }).click();
  expect((await current(page)).threat.id).toBe(STEPS[1][0].id);
});

for (const { width, height, control } of PHONES) {
  test(`на телефоне ${width}×${height}: ровные промежутки, доска на месте, реплики целиком в облачке`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "Только для телефона");
    await page.setViewportSize({ width, height });
    await page.goto("./lessons/threats/");
    await settled(page);
    await expect(page.getByRole("button", { name: "Начать" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Начать" }).click();

    const { fen: position, threat, main } = await current(page);
    const before = await expectStage(page, control, "вопрос");
    expect(before, "доска во всю ширину").toEqual([0, before[1], width]);
    const steady = async (state: string) => expect(await expectStage(page, control, state), state).toEqual(before);
    await page.getByRole("button", { name: "Подсказка" }).click();
    await steady("подсказка");
    await fits(page, STEPS.flat().flatMap((item) => questions(item)));
    await page.getByRole("button", { name: "Решение" }).click();
    await steady("решение");
    await play(page, main, isMobile);
    await steady("угроза на доске");
    await expect(board(page)).toHaveAttribute("data-fen", position);
    await steady("второй шаг");
    await fits(page, STEPS.flat().flatMap((item) => replies(item)));
    await play(page, first(threat.mistakes[0]), isMobile);
    await steady("ошибка");
    await expect(moves(page)).toHaveCount(3);
    await steady("ответ тренера");
    await backButton(page).click();
    await steady("просмотр");
    await page.getByRole("button", { name: "К заданию" }).click();
    await undo(page).click();
    await play(page, first(threat.answers[0]), isMobile);
    await expect(next(page)).toBeVisible();
    await steady("решено");
  });
}

/** Реплики первого шага: они крупнее. */
const questions = (threat: Threat): string[] => {
  const { passed } = open(threat);
  return new Chess(passed).moves({ verbose: true }).map(({ lan }) => `Не совсем. ${explainMiss(passed, lan, threat.weaker.includes(lan))}`);
};

/** Реплики второго шага. */
const replies = (threat: Threat): string[] => {
  const { fen: position, passed } = open(threat);
  return [
    ...threat.threats.map((line) => `Верно! ${explainThreat(passed, line)} Теперь ответь: ходи чёрными.`),
    ...threat.answers.map((line) => `Теперь правильно! ${explainAnswer(position, first(line), passed, threat.threats[0], line.split(" ")[1])}`),
    ...threat.mistakes.map((line) => `Не совсем. ${answerMistake(position, first(line), line.slice(5)).notes.slice(0, 2).join(" ")}`),
  ];
};

/** Подставляет в облачко каждую реплику и смотрит, не нужна ли прокрутка. */
async function fits(page: Page, texts: string[]): Promise<void> {
  expect(texts.length).toBeGreaterThan(500);
  const long = await bubble(page).evaluate((box, texts) => {
    const line = box.querySelector("p")!;
    const was = [...line.childNodes];
    const cut = texts.filter((text) => {
      const [verdict] = text.match(/^.*?[!.]/)!;
      line.innerHTML = `<strong>${verdict}</strong>${text.slice(verdict.length)}`;
      return box.scrollHeight > box.clientHeight;
    });
    line.replaceChildren(...was);
    return cut;
  }, [...new Set(texts)]);
  expect(long).toEqual([]);
}
