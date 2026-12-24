import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { Chess } from "chess.js";
import { COURSES, coverMoves, type OpeningCourse, type OpeningLine } from "@/data/openings";
import { backButton, bubble, face, fen, move, nextButton, settled } from "./helpers";
import { expectStage, PHONES } from "./stage";

const FILES = "abcdefgh";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const played = ({ moves }: OpeningLine) => {
  const chess = new Chess();
  return moves.map(({ san }) => chess.move(san));
};

/** Расстановка: { e2: "wP", … }. */
const placement = (position: string) =>
  Object.fromEntries(new Chess(position).board().flat().flatMap((p) => (p ? [[p.square, p.color + p.type.toUpperCase()]] : [])));

/** Что стоит на большой доске. Фигура не на своём поле помечена. */
const shown = (page: Page) =>
  page.getByTestId("board").evaluate((board) =>
    Object.fromEntries(
      [...board.querySelectorAll<HTMLElement>("[data-square] [data-piece]")].map((piece) => {
        const cell = piece.closest<HTMLElement>("[data-square]")!;
        const [a, b] = [piece.getBoundingClientRect(), cell.getBoundingClientRect()];
        return [cell.dataset.square, piece.dataset.piece + (Math.hypot(a.x - b.x, a.y - b.y) < 1 ? "" : " съехала")];
      }),
    ),
  );

/** Доска совпадает с позицией, когда скольжение закончилось. */
async function expectBoard(page: Page, position: string): Promise<void> {
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position);
  await expect.poll(() => shown(page), position).toEqual(placement(position));
}

type Cell = { color: string; empty: boolean; cut: boolean };

/** Клетки маленькой доски по снимку: цвет в середине, пустая ли, доходит ли рисунок до края клетки. */
async function cells(page: Page, board: Locator): Promise<Cell[]> {
  // Ближе к середине экрана: у краёв доску закрывают шапка и нижняя панель.
  await board.evaluate((node) => node.scrollIntoView({ block: "center" }));
  const png = (await board.screenshot()).toString("base64");
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const brush = canvas.getContext("2d")!;
    brush.drawImage(image, 0, 0);
    const size = image.width / 8;
    return Array.from({ length: 64 }, (_, i) => {
      const [left, top] = [Math.round((i % 8) * size), Math.round(Math.floor(i / 8) * size)];
      const side = Math.floor(size);
      const { data } = brush.getImageData(left, top, side, side);
      const pixel = (x: number, y: number) => [...data.slice((y * side + x) * 4, (y * side + x) * 4 + 3)];
      const background = pixel(2, 2);
      const drawn = (x: number, y: number) => pixel(x, y).reduce((sum, value, k) => sum + Math.abs(value - background[k]), 0) > 120;
      const all = Array.from({ length: side * side }, (_, k) => [k % side, Math.floor(k / side)]);
      return {
        color: pixel(Math.floor(side / 2), Math.floor(side / 2)).join(),
        empty: !all.some(([x, y]) => drawn(x, y)),
        cut: all.some(([x, y]) => (x === 0 || y === 0 || x === side - 1 || y === side - 1) && drawn(x, y)),
      };
    });
  }, png);
}

const square = (i: number, { side }: OpeningCourse) => {
  const [column, row] = [i % 8, Math.floor(i / 8)];
  return side === "w" ? `${FILES[column]}${8 - row}` : `${FILES[7 - column]}${row + 1}`;
};

test.describe("маленькие доски", () => {
  test.use({ deviceScaleFactor: 3 });

  const boards = COURSES.map((course) => ({ course, pieces: placement(played(course.lines[0])[coverMoves(course).length - 1].after) }));
  const boardOf = (page: Page, course: OpeningCourse) => page.getByRole("link", { name: course.name }).locator("[aria-hidden=true]").first();

  test("каждая фигура целиком в своей клетке, и фигур столько же, сколько в позиции", async ({ page }) => {
    await page.goto("./openings/");
    // Ровный фон вместо камня, чтобы на снимке остались только фигуры.
    await page.addStyleTag({ content: ":root { --board-image: none } main [aria-hidden=true] { border-radius: 0 !important }" });
    await page.waitForLoadState("networkidle");
    for (const { course, pieces } of boards) {
      const drawn = await cells(page, boardOf(page, course));
      const taken = drawn.flatMap((cell, i) => (cell.empty ? [] : [square(i, course)]));
      expect(taken.sort(), course.name).toEqual(Object.keys(pieces).sort());
      expect(drawn.flatMap((cell, i) => (cell.cut ? [square(i, course)] : [])), `${course.name}: обрезаны`).toEqual([]);
    }
  });

  test("показывают выбранные доску и фигуры", async ({ page }) => {
    // Вместо фигур — сплошные цвета: по цвету видно, какая картинка и точно ли она легла в клетку.
    const kinds = ["w", "b"].flatMap((color) => [..."PNBRQK"].map((type) => color + type));
    const color = Object.fromEntries(kinds.map((kind, i) => [kind, `${20 + i * 20},${240 - i * 20},${i % 2 ? 200 : 60}`]));
    const paint = (rgb: string) => `linear-gradient(rgb(${rgb}), rgb(${rgb}))`;
    await page.goto("./openings/");
    await page.addStyleTag({
      content: `:root { --board-image: ${paint("0,0,0")}; ${kinds.map((kind) => `--piece-${kind}: ${paint(color[kind])}`).join("; ")} }`,
    });
    for (const { course, pieces } of boards) {
      const drawn = await cells(page, boardOf(page, course));
      expect(Object.fromEntries(drawn.map((cell, i) => [square(i, course), cell.color])), course.name).toEqual(
        Object.fromEntries(drawn.map((_, i) => [square(i, course), color[pieces[square(i, course)]] ?? "0,0,0"])),
      );
    }
  });
});

for (const { width, height, control } of [...PHONES, { width: 393, height: 659, control: 48 }, { width: 1280, height: 800, control: 0 }]) {
  test(`реплика, доска и кнопки видны вместе и стоят на месте, ${width}×${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile !== control > 0, "Размер другого устройства");
    await page.setViewportSize({ width, height });
    await page.goto("./openings/italian/");
    await expect(page.getByTestId("board")).toBeVisible();
    const parts = [bubble(page), page.getByTestId("board"), nextButton(page), page.getByRole("group", { name: "Кнопки варианта" })];
    const places = async () => {
      await settled(page);
      const boxes = await Promise.all(parts.slice(1).map((item) => item.boundingBox()));
      return boxes.map((box) => [box!.x, box!.y, box!.width, box!.height].map(Math.round));
    };
    const before = await places();
    const [, [x, y, wide, high], [left, top, row]] = before;
    // Соперник ходит и сам, поэтому нажатия не считаем: листаем, пока вариант не кончится.
    for (;;) {
      const state = `позиция ${await fen(page)}`;
      for (const item of parts) await expect(item, state).toBeInViewport({ ratio: 1 });
      expect(await places(), state).toEqual(before);
      if (isMobile) await expectStage(page, control, state, true);
      if (await nextButton(page).isDisabled()) break;
      // Касание, как у человека: click при заминке сам прокручивает страницу.
      if (isMobile) await page.touchscreen.tap(x + wide / 2, y + high / 2);
      else await nextButton(page).click();
    }
    await expect(button(page, "Играть с этой позиции")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    if (!isMobile) return;
    // Лишние нажатия там, где были «›» и «Отменить», не должны начать партию.
    await page.touchscreen.tap(x + wide / 2, y + high / 2);
    await expect(bubble(page)).toContainText("Готово");
    await page.touchscreen.tap(left + (row * 5) / 6, top + control / 2);
    await expect(bubble(page)).toContainText("Теперь по памяти");
    expect(await places()).toEqual(before);
  });
}

test("с домашнего экрана iPhone вариант открывается сверху, даже если список чуть прокручен", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Полоса с часами есть только на телефоне");
  await page.setViewportSize(PHONES[0]);
  await page.goto("./openings/");
  // Высота полосы с часами: сам браузер в тесте её не знает.
  await page.addStyleTag({ content: ":root { --safe-top: 62px !important }" });
  const course = page.getByRole("link", { name: COURSES[0].name });
  await expect(course).toBeVisible();
  await settled(page);
  await page.evaluate(() => scrollTo(0, 50));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(50);
  await course.click();
  await expect(page.getByTestId("board")).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("вариант до конца, потом по памяти: стрелка только после ошибки", async ({ page }) => {
  const line = COURSES[0].lines[0];
  const moves = played(line);
  const arrows = page.getByTestId("arrows").locator("path");
  await page.goto("./openings/italian/");
  await expect(arrows).toHaveCount(1);

  // Неверный ход виден на доске, а потом фигура возвращается.
  const start = (await fen(page))!;
  await move(page, "d2", "d4", "opening");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /3P4/);
  await expect(bubble(page)).toContainText(/другой ход: пешка\se4\./);
  await expectBoard(page, start);
  await expect(face(page)).toHaveAttribute("data-mood", "calm");

  const walk = async (each?: (i: number) => Promise<void>) => {
    for (const [i, { from, to, color, before }] of moves.entries()) {
      if (color !== "w") continue;
      await expectBoard(page, before);
      await each?.(i);
      await move(page, from, to, "opening");
    }
    await expectBoard(page, moves.at(-1)!.after);
  };
  await walk(() => expect(arrows).toHaveCount(1));
  await expect(bubble(page)).toContainText("Готово");
  await expect(face(page)).toHaveAttribute("data-mood", "victory");

  await button(page, "По памяти").click();
  await expect(face(page)).toHaveAttribute("data-mood", "calm");
  await walk(async (i) => {
    await expect(arrows).toHaveCount(0);
    if (i !== 2) return;
    await expect(bubble(page)).not.toContainText("конь f3");
    await move(page, "b1", "c3", "opening");
    await expect(bubble(page)).toContainText(/другой ход: конь\sf3\./);
    await expectBoard(page, moves[i].before);
    await expect(arrows).toHaveCount(1);
  });
  await expect(bubble(page)).toContainText("Подсказок понадобилось: 1");

  await button(page, "Играть с этой позиции").click();
  await expect(page.locator("#play-square-b3 [data-piece=wB]")).toBeVisible();
});

/** Итальянская партия после 1.e4 e5 2.Nf3 Nc6: дальше Bc4, а Nxe5 отдаёт коня за пешку. */
async function knightsOut(page: Page): Promise<{ line: string; wrong: string; reply: string }> {
  const line = played(COURSES[0].lines[0])[3].after;
  await expect(page.getByTestId("board")).toBeVisible();
  for (const [from, to] of [["e2", "e4"], ["g1", "f3"]]) {
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
    await move(page, from, to, "opening");
  }
  await expectBoard(page, line);
  const chess = new Chess(line);
  return { line, wrong: chess.move("Nxe5").after, reply: chess.move("Nxe5").after };
}

test("плохой ход: тренер отвечает на доске, говорит почему и ждёт отмены", async ({ page, isMobile }) => {
  await page.goto("./openings/italian/");
  await expect(page.getByTestId("board")).toBeVisible();
  // Пока кнопка вылетает, Playwright ради неё прокручивает страницу.
  await settled(page);
  await button(page, "По памяти").click();
  const { line, wrong, reply } = await knightsOut(page);
  const strip = page.getByTestId("moves");
  await expect(strip.getByRole("listitem")).toHaveCount(2);

  await move(page, "f3", "e5", "opening");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", wrong);
  await expectBoard(page, reply);
  await expect(bubble(page)).toContainText(/Конь\se5 попадает под бой: забираю его конём\./);
  await expect(strip.getByRole("listitem")).toHaveCount(3);
  await expect(nextButton(page)).toBeDisabled();
  await expect(button(page, "Подсказка")).toBeDisabled();
  if (isMobile) await expectStage(page, page.viewportSize()!.height < 736 ? 48 : 56, "ответ тренера", true);
  // Сама позиция не возвращается, и ходить в ней нельзя.
  await move(page, "d2", "d4", "opening");
  await page.waitForTimeout(1500);
  await expectBoard(page, reply);

  await button(page, "Отменить").click();
  await expectBoard(page, line);
  await expect(bubble(page)).toContainText(/^Здесь другой ход: слон\sc4\./);
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(1);

  // Второй раз на том же шаге: «‹» тоже убирает ошибку, а шаг засчитан один раз.
  await move(page, "f3", "e5", "opening");
  await expectBoard(page, reply);
  await backButton(page).click();
  await expectBoard(page, line);
  await expect(nextButton(page)).toBeDisabled();
  for (const { from, to, color, before } of played(COURSES[0].lines[0]).slice(4)) {
    if (color !== "w") continue;
    await expectBoard(page, before);
    await move(page, from, to, "opening");
  }
  await expect(bubble(page)).toContainText("Подсказок понадобилось: 1");
});

test("неплохой ход не из этого варианта возвращается сам, и об этом сказано честно", async ({ page }) => {
  await page.goto("./openings/italian/");
  const { line } = await knightsOut(page);
  // Движок к этому времени уже загружен.
  await move(page, "f1", "b5", "opening");
  await expect(bubble(page)).toContainText(/^Так тоже можно, но здесь другой ход: слон\sc4\./);
  await expectBoard(page, line);
  await expect(page.getByTestId("arrows").locator("path")).toHaveCount(1);
});

test("по памяти: подсказка показывает ход, а «›» листает только сделанные ходы", async ({ page }) => {
  await page.goto("./openings/italian/");
  await button(page, "По памяти").click();
  const arrows = page.getByTestId("arrows").locator("path");
  const start = (await fen(page))!;
  await expect(nextButton(page)).toBeDisabled();
  await expect(button(page, "Отменить")).toBeDisabled();
  await expect(arrows).toHaveCount(0);

  await button(page, "Подсказка").click();
  await expect(bubble(page)).toContainText(/^Подсказка: пешка\se4\./);
  await expect(arrows).toHaveCount(1);
  await expectBoard(page, start);
  await expect(button(page, "Подсказка")).toBeDisabled();
  await expect(nextButton(page)).toBeDisabled();

  const [first, second] = played(COURSES[0].lines[0]);
  await move(page, "e2", "e4", "opening");
  await expectBoard(page, second.after);
  // Подсказка засчитана: первый шаг на полосе жёлтый.
  await expect(page.getByTestId("run-strip").locator(".bg-brass")).toHaveCount(1);
  await button(page, "Отменить").click();
  await expectBoard(page, start);
  await nextButton(page).click();
  await expectBoard(page, first.after);
  await expectBoard(page, second.after);
  await expect(nextButton(page)).toBeDisabled();
});

for (const [name, block] of [
  ["не загрузился", (route: Route) => route.abort()],
  ["не отвечает", () => {}],
] as const) {
  test(`движок ${name}: неверный ход просто возвращается`, async ({ page }) => {
    await page.route("**/engine/**", block);
    await page.goto("./openings/italian/");
    const { line, wrong } = await knightsOut(page);
    await move(page, "f3", "e5", "opening");
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", wrong);
    await expect(bubble(page)).toContainText(/^Здесь другой ход: слон\sc4\./);
    await expectBoard(page, line);
  });
}

test("ответ на ошибку не догоняет другой вариант", async ({ page }) => {
  await page.goto("./openings/italian/");
  const start = (await fen(page))!;
  for (const leave of ["Чёрные сразу выводят второго коня", "По памяти", "Сначала"]) {
    await knightsOut(page);
    await move(page, "f3", "e5", "opening");
    await button(page, leave).click();
    await page.waitForTimeout(1200);
    await expectBoard(page, start);
    await expect(page.getByTestId("run-strip").locator(".bg-brass")).toHaveCount(0);
  }
});

test("ловушка с превращением: ферзь вместо коня — это другой ход", async ({ page }) => {
  await page.goto("./openings/albin/");
  await page.getByRole("button", { name: "Ловушка: пешка станет конём" }).click();
  // Нажимаем только за себя: белые отвечают сами.
  for (const { color, before } of played(COURSES.find(({ id }) => id === "albin")!.lines[1]).slice(0, 13)) {
    if (color !== "b") continue;
    await expectBoard(page, before);
    await nextButton(page).click();
  }
  await expect(bubble(page)).toContainText("Именно конь");
  await move(page, "f2", "g1", "opening");
  await button(page, "ферзь").click();
  await expect(bubble(page)).toContainText("Превращать пешку стоило в другую фигуру.");
  await button(page, "Отменить").click();
  await expect(bubble(page)).toContainText("пешка бьёт на g1 с превращением в коня");
  await move(page, "f2", "g1", "opening");
  await button(page, "конь").click();
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^rnbqk1nr\/ppp2ppp\/8\/4P3\/1BP5\/8\/PP2K1PP\/RN1Q1BnR w/);
});

test("смена варианта посреди хода не оставляет чужих фигур", async ({ page }) => {
  await page.goto("./openings/italian/");
  await expect(page.getByTestId("board")).toBeVisible();
  const start = (await fen(page))!;
  for (const pause of [0, 60, 120]) {
    for (let i = 0; i < 6; i++) await nextButton(page).click();
    await page.waitForTimeout(pause);
    await page.getByRole("button", { name: "Чёрные сразу выводят второго коня" }).click();
    await expectBoard(page, start);
    await page.getByRole("button", { name: "Спокойный вариант" }).click();
    await expectBoard(page, start);
  }
});

for (const course of COURSES) {
  test(`${course.name}: фигуры совпадают с позицией во всех вариантах`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "Достаточно проверить на iPhone");
    // Паузы перед ответом соперника проматываем.
    await page.clock.install();
    await page.goto(`./openings/${course.id}/`);
    for (const line of course.lines) {
      await page.getByRole("button", { name: line.name, exact: true }).click();
      for (const { from, to, color, after, promotion } of played(line)) {
        if (color === course.side) {
          await move(page, from, to, "opening");
          // Автоферзь включён, но вариант учит превращать в коня: выбор остаётся за учеником.
          if (promotion) await button(page, "конь").click();
        } else {
          await page.clock.fastForward(1000);
          await expectBoard(page, after);
        }
      }
      await expectBoard(page, played(line).at(-1)!.after);
      await expect(bubble(page)).toContainText("Готово");
    }
  });
}
