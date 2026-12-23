import { expect, test, type Locator, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import { COURSES, type OpeningCourse, type OpeningLine } from "@/data/openings";
import { bubble, face, fen, move, settled } from "./helpers";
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

  const boards = COURSES.map((course) => ({ course, pieces: placement(played(course.lines[0])[course.side === "w" ? 4 : 5].after) }));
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

test("реплика, доска и кнопки видны вместе и стоят на месте", async ({ page, isMobile }) => {
  const sizes = isMobile ? [...PHONES, { width: 393, height: 659, control: 48 }] : [{ width: 1280, height: 800, control: 0 }];
  for (const { width, height, control } of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto("./openings/italian/");
    await expect(page.getByTestId("board")).toBeVisible();
    const steps = COURSES[0].lines[0].moves.length;
    const last = (step: number) => button(page, isMobile && step === steps ? "По памяти" : "Вперёд");
    const places = async (step: number) => {
      await settled(page);
      const boxes = await Promise.all([page.getByTestId("board"), last(step)].map((item) => item.boundingBox()));
      return boxes.map((box) => [Math.round(box!.x), Math.round(box!.y), Math.round(box!.width)]);
    };
    const before = await places(0);
    for (let step = 0; step <= steps; step++) {
      const state = `${width}×${height}, шаг ${step}`;
      for (const item of [bubble(page), page.getByTestId("board"), last(step)]) await expect(item, state).toBeInViewport({ ratio: 1 });
      expect(await places(step), state).toEqual(before);
      if (isMobile) await expectStage(page, control, state, true);
      if (step < steps) await button(page, "Вперёд").click();
    }
    await expect(button(page, "Играть с этой позиции")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    if (!isMobile) continue;
    // Лишнее нажатие там, где была «Вперёд», не должно начать партию.
    const [, [x, y, wide]] = before;
    await page.touchscreen.tap(x + wide / 2, y + control / 2);
    await expect(bubble(page)).toContainText("Теперь по памяти");
    expect(await places(0)).toEqual(before);
  }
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
  await expect(bubble(page)).toContainText("Здесь другой ход: пешка e4.");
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
    await expect(bubble(page)).toContainText("Здесь другой ход: конь f3.");
    await expectBoard(page, moves[i].before);
    await expect(arrows).toHaveCount(1);
  });
  await expect(bubble(page)).toContainText("Подсказок понадобилось: 1");

  await button(page, "Играть с этой позиции").click();
  await expect(page.locator("#play-square-b3 [data-piece=wB]")).toBeVisible();
});

test("смена варианта посреди хода не оставляет чужих фигур", async ({ page }) => {
  await page.goto("./openings/italian/");
  await expect(page.getByTestId("board")).toBeVisible();
  const start = (await fen(page))!;
  for (const pause of [0, 60, 120]) {
    for (let i = 0; i < 6; i++) await button(page, "Вперёд").click();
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
      for (const { from, to, color, after } of played(line)) {
        if (color === course.side) await move(page, from, to, "opening");
        else {
          await page.clock.fastForward(1000);
          await expectBoard(page, after);
        }
      }
      await expectBoard(page, played(line).at(-1)!.after);
      await expect(bubble(page)).toContainText("Готово");
    }
  });
}
