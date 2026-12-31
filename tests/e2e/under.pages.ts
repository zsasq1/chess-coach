import { expect, test, type Locator, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION, type Color } from "chess.js";
import type { SavedGame } from "@/lib/game/types";
import { backButton, expectBoard, move, nextButton } from "./helpers";
import { openReport, sample } from "./report";

type Moves = Pick<SavedGame["moves"][number], "uci" | "san" | "fen">[];

/** Кладёт в браузер партию, в которой ход ученика, и открывает её. */
async function openGame(page: Page, player: Color, startFen: string, moves: Moves): Promise<void> {
  await page.goto("./games/");
  await page.getByRole("heading", { name: "Партии", exact: true }).waitFor();
  await page.evaluate(async (game) => {
    // Базу создаёт сам сайт: открытая раньше него, она осталась бы пустой.
    while (!(await indexedDB.databases()).some(({ name }) => name === "chess-coach")) await new Promise((done) => setTimeout(done, 50));
    const opening = indexedDB.open("chess-coach", 1);
    await new Promise((done) => (opening.onsuccess = done));
    const saving = opening.result.transaction("games", "readwrite");
    saving.objectStore("games").put({ ...game, updatedAt: new Date().toISOString() });
    await new Promise((done) => (saving.oncomplete = done));
    opening.result.close();
  }, {
    id: "under", playerColor: player, level: 700, startFen, outcome: null, reason: null, opening: null, accuracy: null, summary: null, chat: [],
    moves: moves.map((move) => {
      const mine = !move.fen.includes(` ${player} `);
      return { ...move, by: mine ? "player" : "coach", white: 0.5, score: "0.0", ...(mine && { cls: "good", loss: 0.03 }) };
    }),
  });
  await page.goto("./");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", moves.at(-1)!.fen);
}

const played = (sans: string): Moves => {
  const chess = new Chess();
  return sans.split(" ").map((san) => {
    const { from, to, san: text, after } = chess.move(san);
    return { uci: from + to, san: text, fen: after };
  });
};

/** Дебют Вант-Круйса со снимка игрока: последним сходил тренер. */
const VAN_KRUIJS = played("e3 d5 d4 Nf6 Nf3 g6 Bb5+ Bd7 O-O Bg7 Ne5 e6 b3 Nc6 Bxc6 Bxc6 c4 b6 b4 Bd7 b5 a5 Ba3 Bf8 Nd2 Bh6 Rb1 Bg7 Qc2 a4 e4");

/** Партия, в которой пропадает по фигуре за ход. Правила здесь не важны: важно, что лежит под доской. */
function emptied(white: string, black: string): Moves {
  let board = DEFAULT_POSITION.split(" ")[0].replaceAll("8", "11111111");
  return Array.from({ length: Math.max(white.length, black.length) * 2 }, (_, i) => {
    const mine = i % 2 === 0;
    const gone = mine ? black[i / 2] : white[(i - 1) / 2]?.toUpperCase();
    if (gone) board = board.replace(gone, "1");
    return { uci: mine ? "g1f3" : "g8f6", san: "Nf3", fen: `${board.replace(/1+/g, ({ length }) => String(length))} ${mine ? "b" : "w"} - - 0 ${i + 1}` };
  });
}

test("съеденные фигуры видны на тёмном фоне и помещаются в одну строку", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openGame(page, "w", DEFAULT_POSITION, emptied("ppppppppnnbbrrq", "ppppppnnbbrr"));
  const row = await page.getByTestId("won").evaluate((won) => {
    const channels = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
    const light = (color: string) => {
      const [r, g, b] = channels(color).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ground = light(getComputedStyle(document.body).backgroundColor);
    const contrast = (color: string) => (Math.max(light(color), ground) + 0.05) / (Math.min(light(color), ground) + 0.05);
    const box = won.parentElement!;
    const sides = [...box.children].map((side) => [...side.querySelectorAll("svg, span:last-child:not(:has(svg))")].map((part) => part.getBoundingClientRect()));
    return {
      height: box.offsetHeight,
      pieces: box.querySelectorAll("svg").length,
      // Заметна заливка или контур.
      weakest: Math.min(...[...box.querySelectorAll("svg path:first-child")].map((path) => Math.max(contrast(getComputedStyle(path).fill), contrast(getComputedStyle(path).stroke)))),
      tops: new Set(sides.flat().filter(({ height }) => height > 20).map(({ top }) => Math.round(top))).size,
      ends: sides.map((side) => [Math.min(...side.map(({ left }) => left)), Math.max(...side.map(({ right }) => right))]),
    };
  });
  expect(row.pieces).toBe(27);
  expect(row.height).toBeLessThanOrEqual(24);
  expect(row.weakest).toBeGreaterThanOrEqual(3);
  expect(row.tops, "одна строка").toBe(1);
  const [[left, middle], [next, right]] = row.ends;
  expect(left).toBeGreaterThanOrEqual(15);
  expect(middle, "стороны не наезжают друг на друга").toBeLessThan(next);
  expect(right, "перевес виден целиком").toBeLessThanOrEqual(305);
});

/** Ждём, пока в ленте останутся только целые ходы. fade — ширина растушёвки по краям. */
async function expectWhole(page: Page, state: string, fade = 0): Promise<void> {
  await expect.poll(() => page.getByTestId("moves").getByRole("list").evaluate((list, fade) => {
    const box = list.getBoundingClientRect();
    const seen = [...list.querySelectorAll("li > *")].filter((part) => part.textContent && getComputedStyle(part).opacity !== "0");
    const cut = seen.filter((part) => {
      const text = document.createRange();
      // Поле вокруг хода может уйти за край, сама запись — нет.
      text.selectNodeContents(part.querySelector("span > span") ?? part);
      const { left, right } = text.getBoundingClientRect();
      return left < box.left + fade - 1 || right > box.right - fade + 1;
    });
    const current = list.querySelector("[aria-current]");
    return { cut: cut.map((part) => part.textContent), current: !current || seen.includes(current), empty: !seen.length };
  }, fade), state).toEqual({ cut: [], current: true, empty: false });
}

for (const width of [402, 320]) {
  test(`лента партии: у краёв только целые ходы, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 874 });
    await openGame(page, "b", DEFAULT_POSITION, VAN_KRUIJS);
    const strip = page.getByTestId("moves");
    await expectWhole(page, "последний ход");
    for (let i = 1; i <= 8; i++) {
      await backButton(page).click();
      await expect(strip.locator("[aria-current]")).toHaveText(new RegExp(`${VAN_KRUIJS.at(-1 - i)!.san.replace(/^[A-Z]x?/, "").replace("+", "\\+")}$`));
      await expectWhole(page, `назад ${i}`);
    }
    // Ленту остановили пальцем где попало.
    for (const left of [101, 333, 517]) {
      await strip.getByRole("list").evaluate((list, left) => list.scrollTo({ left }), left);
      await expect.poll(() => strip.getByRole("list").evaluate((list) => {
        const box = list.getBoundingClientRect();
        return [...list.querySelectorAll("li > button")].filter((move) => {
          const { left, right } = move.getBoundingClientRect();
          return getComputedStyle(move).opacity !== "0" && (left < box.left - 7 || right > box.right + 7);
        }).length;
      }), `сдвиг ${left}`).toBe(0);
    }
    await strip.getByRole("button", { name: /c3|c4/ }).first().click();
    await expect(strip.locator("[aria-current]")).toHaveText("c4");
    await expectWhole(page, "нажатие на ход");
  });
}

test("лента дебюта и разбора: у краёв только целые ходы, а в списке на компьютере видны все", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("./openings/italian/");
  for (let i = 0; i < 7; i++) {
    await nextButton(page).click();
    await expectWhole(page, `дебют ${i}`);
  }
  await openReport(page, sample("long"), "moves");
  await expect(page.getByTestId("moves")).toBeVisible();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await expectWhole(page, "разбор", 20);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => page.getByTestId("moves").getByRole("listitem").evaluateAll((rows) =>
    rows.flatMap((row) => [...row.children]).filter((part) => getComputedStyle(part).opacity !== "1").length)).toBe(0);
});

test("значок оценки не выходит за доску и не закрывает соседние поля", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 402, height: 874 });
  for (const player of ["w", "b"] as const) {
    for (const square of ["a1", "a8", "h1", "h8", "a4", "h5"]) {
      // Ладья ученика стоит на нужном поле, тренер ответил королём.
      const chess = new Chess("8/8/8/3k4/8/4K3/8/8 w - - 0 1");
      chess.put({ type: "r", color: player }, square as "a1");
      const [pieces] = chess.fen().split(" ");
      const coach = player === "w" ? "b" : "w";
      await openGame(page, player, `${pieces} ${player} - - 0 1`, [
        { uci: `${square}${square}`, san: "Ra1", fen: `${pieces} ${coach} - - 1 1` },
        { uci: "d5d5", san: "Kd5", fen: `${pieces} ${player} - - 2 2` },
      ]);
      const badge = page.locator(".badge-pop");
      await expect(badge).toBeVisible();
      await badge.evaluate((node) => Promise.all(node.getAnimations().map(({ finished }) => finished)));
      const [mark, board, cell] = [await badge.boundingBox(), await page.getByTestId("board").boundingBox(), await page.locator(`#play-square-${square}`).boundingBox()];
      const state = `${player} ${square}`;
      const [right, bottom] = [mark!.x + mark!.width, mark!.y + mark!.height];
      expect(mark!.x, state).toBeGreaterThan(cell!.x);
      expect(bottom, state).toBeLessThan(cell!.y + cell!.height);
      expect(Math.min(mark!.y - board!.y, board!.x + board!.width - right), `${state}: край доски`).toBeGreaterThan(1);
      // Фигуры отступают от края поля примерно на 5 точек.
      expect(Math.max(cell!.y - mark!.y, right - cell!.x - cell!.width), `${state}: соседнее поле`).toBeLessThan(3);
    }
  }
});

/** Держит кнопку, пока не выполнится условие. */
async function hold(page: Page, button: Locator, until: () => Promise<void>): Promise<void> {
  await button.hover();
  await page.mouse.down();
  await until();
  await page.mouse.up();
}

test("стрелку держат: ходы бегут, пока не отпустят, а нажатие листает по одному", async ({ page }) => {
  const long = sample("long");
  const moves = long.moves.slice(0, long.moves.findLastIndex(({ fen }) => fen.includes(` ${long.playerColor} `)) + 1);
  const fens = [DEFAULT_POSITION, ...moves.map(({ fen }) => fen)];
  const last = fens.length - 1;
  const board = page.getByTestId("board");
  const index = async () => fens.indexOf((await board.getAttribute("data-fen"))!);
  await openGame(page, long.playerColor, DEFAULT_POSITION, moves);

  await backButton(page).click();
  await page.waitForTimeout(500);
  expect(await index(), "одно нажатие — один ход").toBe(last - 1);

  await hold(page, backButton(page), () => expect.poll(index, { intervals: [30] }).toBeLessThan(last - 6));
  const stopped = await index();
  expect(stopped, "остановились не в начале").toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(await index(), "после отпускания ходы стоят").toBeGreaterThanOrEqual(stopped - 1);
  const rest = await index();
  await backButton(page).click();
  await expect.poll(index, "нажатие после удержания").toBe(rest - 1);

  await hold(page, backButton(page), () => expect(backButton(page)).toBeDisabled());
  expect(await index()).toBe(0);
  await nextButton(page).click();
  await expect.poll(index, "от начала вперёд").toBe(1);

  await hold(page, nextButton(page), () => expect(nextButton(page)).toBeDisabled());
  expect(await index()).toBe(last);
  await expectBoard(page, fens[last]);
});

test("разбор: стрелку держат до конца партии и обратно, фигуры не путаются", async ({ page }) => {
  const long = sample("long");
  await openReport(page, long, "moves");
  const back = page.getByRole("button", { name: "Предыдущий ход" });
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", long.moves[0].fen);
  await hold(page, nextButton(page), () => expect(nextButton(page)).toBeDisabled());
  await expectBoard(page, long.moves.at(-1)!.fen);
  await expect(page.getByTestId("moves").locator("[aria-current]")).toBeInViewport();
  await hold(page, back, () => expect(back).toBeDisabled());
  await expectBoard(page, DEFAULT_POSITION);
});

test("анализ: «Назад» и «Вперёд» тоже можно держать", async ({ page }) => {
  const game = sample("win");
  await openReport(page, game, "analysis");
  const [back, next] = ["Ход назад", "Ход вперёд"].map((name) => page.getByRole("button", { name }));
  const chess = new Chess(game.moves[0].fen);
  await expectBoard(page, chess.fen());
  for (const san of ["e5", "Nf3", "Nc6", "Bc4"]) {
    const { from, to, after } = chess.move(san);
    await move(page, from, to, "analysis");
    await expectBoard(page, after);
  }
  await hold(page, back, () => expect(back).toBeDisabled());
  await expectBoard(page, game.moves[0].fen);
  await hold(page, next, () => expect(next).toBeDisabled());
  await expectBoard(page, chess.fen());
});
