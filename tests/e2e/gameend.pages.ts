import { readdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DEFAULT_POSITION } from "chess.js";
import { botOf } from "@/lib/bots";
import { HOLD } from "@/lib/coach/emotions";
import type { SavedGame } from "@/lib/game/types";
import { calm, closeEnd, endWindow, face, fen, gameEnd, holdEngine, move, myTurn, newGame, settled } from "./helpers";
import { openTable, FRIEND } from "./friendtable";
import { putGame, sample } from "./report";

const GOSHA = botOf("gosha")!;
const button = (at: Page | Locator, name: string) => at.getByRole("button", { name, exact: true }).filter({ visible: true });
const board = (page: Page) => page.getByTestId("board");
/** Дольше, чем окно ждёт само. */
const LONG_MS = 1900;

const reply = (uci: string, san: string, fen: string) => ({ uci, san, by: "coach" as const, fen, white: 0.9, score: "5.0" });
const unfinished = (patch: Partial<SavedGame>): SavedGame => ({
  ...sample("win"), id: "ending", playerColor: "w", level: 700, outcome: null, reason: null, opening: null, accuracy: null, summary: null, chat: [], ...patch,
});
/** Ладья a1 ставит мат на a8. */
const MATE = unfinished({ startFen: "7k/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", moves: [reply("h8g8", "Kg8", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 1 2")] });
/** Любой ход ладьёй без взятия — пятидесятый. */
const DRAW = unfinished({ startFen: "8/8/3k4/8/8/3K4/8/R6r b - - 98 90", moves: [reply("h1h2", "Rh2", "8/8/3k4/8/8/3K4/7r/R7 w - - 99 91")] });
/** Обычное начало: дальше остаётся сдаться. */
const PLAIN = unfinished({
  startFen: DEFAULT_POSITION,
  moves: [
    { uci: "e2e4", san: "e4", by: "player", fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", white: 0.5, score: "0.0", cls: "book", loss: 0 },
    { ...reply("e7e5", "e5", "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"), white: 0.5, score: "0.0" },
  ],
});
const withBot = (game: SavedGame): SavedGame => ({ ...game, bot: GOSHA.id, level: GOSHA.rating, style: GOSHA.style });

async function open(page: Page, game: SavedGame): Promise<void> {
  await putGame(page, game);
  await page.goto(game.bot ? "./bots/" : "./");
  await myTurn(page);
  await settled(page);
}
async function giveUp(page: Page): Promise<void> {
  await button(page, "Сдаться").click();
  await button(page, "Сдаться").click();
}

/** Что видно в окне: слова, кнопки, фигура на своём поле маленькой доски. column и row — слева и сверху, с нуля. */
async function expectEnd(end: Locator, { title, reason, rival, rating, piece, buttons }: {
  title: string; reason: string | RegExp; rival: string; rating: string | RegExp; piece: { name: string; column: number; row: number }; buttons: string[];
}): Promise<void> {
  await expect(end.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(end.getByTestId("end-reason")).toHaveText(reason);
  await expect(end.getByTestId("end-rival")).toHaveText(rival);
  await expect(end.getByTestId("end-rating")).toContainText(rating);
  await expect(end.getByTestId("end-words")).not.toBeEmpty();
  await expect(end.getByTestId("coach-face").or(end.getByTestId("end-words")).first()).toBeVisible();
  for (const name of [...buttons, "Закрыть"]) await expect(button(end, name)).toBeEnabled();
  const places = await end.evaluate((dialog, name) => {
    for (const node of dialog.querySelectorAll<HTMLElement>("[aria-hidden=true]")) {
      const { backgroundImage, backgroundPosition } = getComputedStyle(node);
      if (!backgroundImage.includes("board.webp") || !backgroundImage.includes(`/${name}.webp`)) continue;
      const layers = backgroundImage.split(/,(?![^(]*\))/);
      return backgroundPosition.split(",").filter((_, i) => layers[i].includes(`/${name}.webp`)).map((at) => at.trim().split(" ").map((part) => Math.round((parseFloat(part) * 7) / 100)));
    }
    return null;
  }, piece.name);
  expect(places, "последняя позиция").toContainEqual([piece.column, piece.row]);
}

for (const [who, game, name, whom, path] of [
  ["тренер", MATE, "Виктор", "тренера", "./"],
  ["бот", withBot(MATE), GOSHA.name, "Гоши", "./bots/"],
] as const) {
  test(`${who}: после мата окно выходит само, когда позиция уже видна, и ведёт в отчёт`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    for (const [id, outcome] of [["one", "win"], ["two", "draw"]] as const) await putGame(page, { ...game, id, outcome, reason: "Мат." });
    await open(page, game);
    // Счёт встреч к концу партии уже известен.
    await expect(page.locator("[title='Счёт всех партий']").filter({ visible: true }).first()).toContainText(/1\.5|0\.5/);
    await page.evaluate(() => {
      const times: Record<string, number> = ((window as never as { times: Record<string, number> }).times = {});
      const start = document.querySelector("[data-testid=board]")!.getAttribute("data-fen");
      const note = (key: string, ready: boolean) => { if (ready) times[key] ??= performance.now(); };
      new MutationObserver(() => {
        const board = document.querySelector("[data-testid=board]");
        note("move", board !== null && board.getAttribute("data-fen") !== start);
        note("window", document.querySelector("#game-end[open]") !== null);
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await move(page, "a1", "a8");
    const end = await gameEnd(page);
    const { move: moved, window: opened } = await page.evaluate(() => (window as never as { times: Record<string, number> }).times);
    expect(opened - moved, "последняя позиция видна около секунды").toBeGreaterThan(900);
    await expectEnd(end, {
      title: "Победа!", reason: "мат", rival: `против ${whom}`, rating: "Счёт 2,5 : 0,5", piece: { name: "wR", column: 0, row: 0 }, buttons: ["Реванш", "Новая партия"],
    });

    const report = end.getByRole("link", { name: "Отчёт о партии" });
    await expect(report).toHaveAttribute("href", /\/review\/?\?id=ending$/);
    // Страница отчёта загружена ещё во время партии: сеть уже не нужна.
    await page.context().setOffline(true);
    await report.click();
    await expect(page).toHaveURL(/\/review\/\?id=ending$/);
    await expect(page.getByRole("heading", { name: "Отчёт о партии" })).toBeVisible();
    await page.context().setOffline(false);
    // Назад и по меню: окно уже выходило, второй раз само не выходит.
    await page.goBack();
    await expect(board(page)).toHaveAttribute("data-fen", /^R5k1/);
    await page.waitForTimeout(LONG_MS);
    await expect(endWindow(page)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Разобрать партию" }).filter({ visible: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/chess-coach/${path.slice(2)}`);
    expect(problems).toEqual([]);
  });

  test(`${who}: сдача, крестик и Escape, итог можно открыть снова`, async ({ page }) => {
    await open(page, game === MATE ? PLAIN : withBot(PLAIN));
    await giveUp(page);
    const end = await gameEnd(page);
    await expectEnd(end, {
      title: "Чёрные выиграли", reason: /сда/i, rival: `против ${whom}`, rating: "Счёт 0 : 1", piece: { name: "wP", column: 4, row: 4 }, buttons: ["Реванш", "Новая партия"],
    });
    await button(end, "Закрыть").click();
    await expect(end).toHaveCount(0);
    // Доска на месте: кнопки прежние, ходы листаются.
    for (const role of [page.getByRole("button", { name: "Новая партия" }), page.getByRole("link", { name: "Разобрать партию" })]) await expect(role.filter({ visible: true })).toBeVisible();
    const last = await fen(page);
    await page.getByRole("button", { name: /^(Назад|Предыдущий ход)$/ }).filter({ visible: true }).click();
    await expect(board(page)).not.toHaveAttribute("data-fen", last!);
    await page.waitForTimeout(LONG_MS);
    await expect(end, "закрытое окно само не возвращается").toHaveCount(0);
    await page.getByRole("button", { name: /^(Вперёд|Следующий ход)$/ }).filter({ visible: true }).click();
    await expect(board(page)).toHaveAttribute("data-fen", last!);

    await button(page, "Итог партии").click();
    await expect(end).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(end).toHaveCount(0);
    await expect(button(page, "Итог партии")).toBeFocused();
    await page.waitForTimeout(LONG_MS);
    await expect(end).toHaveCount(0);
    await button(page, "Новая партия").click();
    await expect(page.getByRole("button", { name: game.bot ? "Играть" : "Начать партию", exact: true })).toBeVisible();
  });

  test(`${who}: ничья, «Реванш» с особой позиции — та же сторона`, async ({ page }) => {
    const draw = game === MATE ? DRAW : withBot(DRAW);
    await open(page, draw);
    await move(page, "a1", "a5");
    const end = await gameEnd(page);
    await expectEnd(end, {
      title: "Ничья", reason: /ход/i, rival: `против ${whom}`, rating: "Счёт 0,5 : 0,5", piece: { name: "wR", column: 0, row: 3 }, buttons: ["Реванш", "Новая партия"],
    });
    await button(end, "Реванш").click();
    await expect(end).toHaveCount(0);
    // Партия снова началась с хода соперника из той же позиции.
    await expect(board(page)).toHaveAttribute("data-fen", / w - - \d+ 91$/);
    await expect(button(page, "Подсказка")).toBeEnabled();
  });

  test(`${who}: «Реванш» начинает новую партию другим цветом, «Новая партия» ведёт к выбору`, async ({ page }) => {
    const played = game === MATE ? { ...PLAIN, style: "greedy" as const, level: 900 } : withBot(PLAIN);
    await open(page, played);
    await giveUp(page);
    const again = button(await gameEnd(page), "Реванш");
    // Второе касание не должно начать партию ещё раз и вернуть прежний цвет.
    await again.dblclick();
    await expect(endWindow(page)).toHaveCount(0);
    await myTurn(page, "b");
    const near = await board(page).evaluate((node) => {
      const top = (square: string) => node.querySelector(`#play-square-${square}`)!.getBoundingClientRect().top;
      return top("e8") > top("e1");
    });
    expect(near, "теперь чёрные снизу").toBe(true);
    await expect(page.getByText(`(${played.level})`).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(name, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    if (!played.bot) await expect(page.getByTitle("Характер: жадный").first()).toBeAttached();
    await page.waitForTimeout(LONG_MS);
    await expect(endWindow(page), "у новой партии итога ещё нет").toHaveCount(0);

    // Ещё раз: цвет снова прежний.
    await move(page, "g8", "f6");
    await myTurn(page, "b");
    await giveUp(page);
    await button(await gameEnd(page), "Реванш").click();
    await expect(board(page)).toHaveAttribute("data-fen", DEFAULT_POSITION);
    await myTurn(page);

    await move(page, "g1", "f3");
    await myTurn(page);
    await giveUp(page);
    await button(await gameEnd(page), "Новая партия").click();
    await expect(page.getByRole("button", { name: played.bot ? "Играть" : "Начать партию", exact: true })).toBeVisible();
    await expect(endWindow(page)).toHaveCount(0);
  });
}

test("окно ждёт, пока закроют меню, чат и настройки", async ({ page, isMobile }) => {
  const covers: [string, string][] = [["Настройки партии", "Закрыть"], ...(isMobile ? ([["Чат", "Закрыть"], ["Разделы", "Закрыть"]] as [string, string][]) : [])];
  for (const [name, close] of covers) {
    await open(page, MATE);
    await move(page, "a1", "a8");
    await button(page, name).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(LONG_MS);
    await expect(endWindow(page), `${name}: поверх другого окна итог не выходит`).toHaveCount(0);
    await button(page.getByRole("dialog"), close).click();
    await expect(await gameEnd(page)).toBeVisible();
  }
});

test("движок не успел досмотреть партию: слова уже есть, а плитки ждут верных чисел", async ({ page }) => {
  await open(page, PLAIN);
  const release = await holdEngine(page);
  await giveUp(page);
  const end = await gameEnd(page);
  const tiles = end.getByRole("listitem");
  await expect(tiles).toHaveText(["", "", ""]);
  // Дольше шести секунд окно оценок не ждёт: судит по тем ходам, что уже оценены.
  await expect(end.getByTestId("end-words")).not.toHaveText("Досматриваю последние ходы…");
  await expect(tiles, "ноль зевков пока не доказан").toHaveText(["", "", ""]);
  await release();
  await expect(tiles).toHaveText([/\d/, /\d/, /\d/]);
});

/** Сколько кадров лица нарисовано в окне и на доске: неподвижное лицо — это один кадр. */
async function countFrames(page: Page): Promise<() => Promise<{ end: number; board: number }>> {
  await page.evaluate(() => {
    const frames = ((window as never as { frames: { end: number; board: number } }).frames = { end: 0, board: 0 });
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.canvas.closest("[data-testid=coach-face]")) frames[this.canvas.closest("#game-end") ? "end" : "board"]++;
      return draw.apply(this, args as never);
    } as typeof draw;
  });
  return () => page.evaluate(() => {
    const { frames } = window as never as { frames: { end: number; board: number } };
    const seen = { ...frames };
    Object.assign(frames, { end: 0, board: 0 });
    return seen;
  });
}
/** Самая длинная эмоция успевает доиграть. */
const FACE_MS = 3000;

test("лицо тренера играет эмоцию один раз: в окне, а не на доске", async ({ page }) => {
  await open(page, MATE);
  const frames = await countFrames(page);
  await move(page, "a1", "a8");
  const end = await gameEnd(page);
  await expect(end.getByTestId("coach-face")).toHaveAttribute("data-mood", "champion");
  await expect(face(page), "пока окно открыто, на доске прежнее лицо").toHaveAttribute("data-mood", "calm");
  await page.waitForTimeout(FACE_MS);
  expect(await frames(), "в окне сыграны все кадры, на доске ни одного").toEqual({ end: HOLD.champion + 1, board: 0 });
  await closeEnd(page);
  await expect(face(page)).toHaveAttribute("data-mood", "champion");
  await button(page, "Итог партии").click();
  await gameEnd(page);
  expect(await frames(), "дальше просто остаётся таким").toEqual({ end: 1, board: 1 });
});

test("бот: две сдачи подряд — тренер в окне играет оба раза", async ({ page }) => {
  await open(page, withBot(PLAIN));
  const frames = await countFrames(page);
  await giveUp(page);
  const end = await gameEnd(page);
  await page.waitForTimeout(FACE_MS);
  expect((await frames()).end).toBe(HOLD.love + 1);
  await button(end, "Реванш").click();
  await myTurn(page, "b");
  await move(page, "g8", "f6");
  await myTurn(page, "b");
  await giveUp(page);
  await gameEnd(page);
  await page.waitForTimeout(FACE_MS);
  expect((await frames()).end).toBe(HOLD.love + 1);
});

/**
 * Нажимает на кнопку окна и мимо него в тот же кадр, когда они впервые оказались под пальцем.
 * Всё происходит в самой странице: робот на занятом компьютере нажал бы позже, чем кончается защита.
 * Возвращает, сколько мс прошло с появления кнопки.
 */
async function tapAsSoonAs(page: Page, name: string): Promise<number> {
  const waited = await page.waitForFunction((label) => {
    const seen = window as { shownAt?: number };
    const found = [...document.querySelectorAll("#game-end button")].find(({ textContent }) => textContent === label);
    if (!found) return false;
    seen.shownAt ??= performance.now();
    const { x, y, width, height } = found.getBoundingClientRect();
    if (!found.contains(document.elementFromPoint(x + width / 2, y + height / 2))) return false;
    for (const target of [found, document.querySelector("#game-end [data-testid=veil]")!]) {
      target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    }
    return performance.now() - seen.shownAt + 1;
  }, name);
  return (await waited.jsonValue()) as number;
}

test("второе касание «Сдаться» и поспешное нажатие по окну ничего не нажимают", async ({ page }) => {
  let waited = 0;
  // Защита длится 450 мс. На занятом компьютере и страница может опоздать: такая попытка ничего не говорит.
  for (let left = 5; left > 0 && (waited === 0 || waited > 420); left--) {
    await open(page, PLAIN);
    await button(page, "Сдаться").click();
    await button(page, "Сдаться").click();
    waited = await tapAsSoonAs(page, "Реванш");
  }
  await expect(await gameEnd(page)).toBeVisible();
  await expect(board(page)).toHaveAttribute("data-fen", PLAIN.moves[1].fen);
});

test("окно не загрузилось: остаются кнопки под доской", async ({ page }) => {
  const chunks = ".next-pages/_next/static/chunks";
  const files = readdirSync(chunks, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".js") && readFileSync(`${chunks}/${file}`, "utf8").includes("end-reason"));
  expect(files.length).toBeGreaterThan(0);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.route((url) => files.some((file) => url.pathname.endsWith(file)), (route) => route.abort());
  await open(page, MATE);
  await move(page, "a1", "a8");
  await expect(page.getByRole("link", { name: "Разобрать партию" }).filter({ visible: true })).toBeVisible();
  await expect(face(page), "лицо играет на доске").toHaveAttribute("data-mood", "champion");
  await page.waitForTimeout(LONG_MS);
  await expect(endWindow(page)).toHaveCount(0);
  await expect(button(page, "Итог партии")).toHaveCount(0);
  await button(page, "Новая партия").click();
  await newGame(page);
  await myTurn(page);
  expect(problems).toEqual([]);
});

/** 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6: белые ставят мат на f7. */
const SCHOLAR = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6"];

test("друг: мат, рейтинг, кнопки и отчёт", async ({ page }) => {
  await openTable(page, { moves: SCHOLAR });
  await move(page, "h5", "f7");
  const end = await gameEnd(page);
  await expectEnd(end, {
    title: "Победа!", reason: "мат", rival: `против ${FRIEND.name}`, rating: /820.*20/, piece: { name: "wQ", column: 5, row: 1 }, buttons: ["Реванш", "К друзьям"],
  });
  await end.getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(page).toHaveURL(/\/review\/\?id=friend-1$/);
  await page.goBack();
  await expect(board(page)).toBeVisible();
  await page.waitForTimeout(LONG_MS);
  await expect(end, "после отчёта само не выходит").toHaveCount(0);
  await button(page, "Итог партии").click();
  await expect(end).toBeVisible();
  await calm(page);
  await button(end, "К друзьям").click();
  await expect(page.getByRole("heading", { name: "Друзья", level: 1 })).toBeVisible();
  await expect(board(page)).toHaveCount(0);
});

test("друг сдаётся, пока листаешь ходы и открыты настройки: видна последняя позиция, окно ждёт", async ({ page }) => {
  const table = await openTable(page, { moves: SCHOLAR, rated: false });
  const last = await fen(page);
  await page.getByRole("button", { name: "Предыдущий ход" }).click();
  await expect(board(page)).not.toHaveAttribute("data-fen", last!);
  await button(page, "Настройки партии").click();
  table.end("w", "resign");
  await expect(board(page)).toHaveAttribute("data-fen", last!);
  await page.waitForTimeout(LONG_MS);
  await expect(endWindow(page)).toHaveCount(0);
  await button(page.getByRole("dialog"), "Закрыть").click();
  const end = await gameEnd(page);
  await expect(end.getByRole("heading", { name: "Победа!" })).toBeVisible();
  await expect(end.getByTestId("end-reason")).toHaveText(/сда/i);
  await expect(end.getByTestId("end-rating")).not.toContainText("820");
});

test("друг сдаётся, пока выбираешь фигуру при превращении: выбор исчезает, окно выходит", async ({ page }) => {
  const table = await openTable(page, { moves: ["h2h4", "g7g5", "h4g5", "h7h6", "g5h6", "f8g7", "h6g7", "a7a6"] });
  await move(page, "g7", "h8");
  const picker = page.getByRole("dialog", { name: "Во что превратить пешку?" });
  await expect(picker).toBeVisible();
  table.end("w", "resign");
  await expect(picker).toHaveCount(0);
  await expect(await gameEnd(page)).toBeVisible();
});

test("друг: пока сервер не ответил, кнопки ждут, а отменённая партия окна не даёт", async ({ page }) => {
  const table = await openTable(page, { moves: SCHOLAR });
  table.silent = true;
  await giveUp(page);
  const end = await gameEnd(page);
  await expect(end.getByRole("heading", { name: "Чёрные выиграли" })).toBeVisible();
  for (const name of ["Реванш", "К друзьям", "Отчёт о партии"]) await expect(button(end, name)).toBeDisabled();
  table.silent = false;
  table.end("b", "resign");
  await expect(end.getByTestId("end-rating")).toContainText(/780.*20/);
  await expect(end.getByRole("link", { name: "Отчёт о партии" })).toBeVisible();
  await expect(button(end, "Реванш")).toBeEnabled();

  table.start({ moves: ["e2e4"] });
  table.say({ t: "game", game: table.game! });
  await expect(end).toHaveCount(0);
  table.end(null, "aborted");
  await expect(page.getByTestId("table-status")).toContainText("Партия отменена");
  await page.waitForTimeout(LONG_MS);
  await expect(endWindow(page)).toHaveCount(0);
  await expect(button(page, "Итог партии")).toHaveCount(0);
  await expect(button(page, "Сыграть снова")).toBeVisible();
});

test("друг: реванш в окне — позвать, передумать, отказ, приглашение, согласие", async ({ page, isMobile }) => {
  const table = await openTable(page, { moves: SCHOLAR });
  table.end("w", "resign");
  const end = await gameEnd(page);
  const rival = end.getByTestId("end-rival");

  await button(end, "Реванш").click();
  await expect(rival).toHaveText("Ждём ответа на реванш");
  await expect(button(end, "Отменить")).toBeEnabled();
  table.say({ t: "declined", challenge: "rematch-me", by: FRIEND });
  table.lists();
  await expect(rival).toHaveText(`${FRIEND.name} сейчас не играет`);
  await calm(page);
  await button(end, "Реванш").click();
  await expect(rival).toHaveText("Ждём ответа на реванш");
  await calm(page);
  await button(end, "Отменить").click();
  await expect(rival).toHaveText(`против ${FRIEND.name}`);

  // Приглашение сменило кнопки под пальцем: первые мгновения они не нажимаются.
  table.lists(table.invite("friend"));
  await tapAsSoonAs(page, "Отказаться");
  await expect(rival).toHaveText(`${FRIEND.name} зовёт на реванш`);
  await calm(page);
  await expect(button(end, "Отказаться")).toBeVisible();
  expect(table.sent("decline")).toHaveLength(1);
  if (isMobile) {
    // Самая длинная подпись помещается и на самом узком телефоне.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 568 });
    const gaps = await end.getByRole("group", { name: "Что дальше" }).getByRole("button").evaluateAll((all) => all.map((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      return (node.getBoundingClientRect().width - text.getBoundingClientRect().width) / 2;
    }));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(6);
    await page.setViewportSize(size);
  }
  await button(end, "Принять реванш").click();
  await expect(rival).toHaveText("Начинаем реванш");
  await expect(button(end, "Начинаем…")).toBeDisabled();
  expect(table.sent("accept")).toHaveLength(1);

  table.start();
  table.say({ t: "game", game: table.game! });
  await expect(end).toHaveCount(0);
  await expect(board(page)).toHaveAttribute("data-fen", DEFAULT_POSITION);
  await expect(button(page, "Сдаться")).toBeVisible();
  await page.waitForTimeout(LONG_MS);
  await expect(end).toHaveCount(0);
});

test("друг сдался, пока человек был в другом разделе: итог виден сразу, и после перезагрузки тоже", async ({ page, isMobile }) => {
  const table = await openTable(page, { moves: SCHOLAR });
  // Окно загружается, пока идёт партия.
  await page.waitForTimeout(2200);
  const visit = async (name: string) => {
    if (isMobile) await page.getByRole("button", { name: "Разделы" }).click();
    await page.getByRole("link", { name, exact: true }).filter({ visible: true }).click();
  };
  await visit("Настройки");
  await expect(page.getByRole("heading", { name: "Настройки", level: 1 })).toBeVisible();
  table.end("w", "resign");
  await visit("Друзья");
  await expect(board(page)).toBeVisible();
  await expect(endWindow(page)).toBeVisible({ timeout: 700 });
  await closeEnd(page);
  await visit("Настройки");
  await expect(board(page)).toHaveCount(0);
  await visit("Друзья");
  await expect(board(page)).toBeVisible();
  await page.waitForTimeout(LONG_MS);
  await expect(endWindow(page), "закрытое окно по меню не возвращается").toHaveCount(0);

  await page.reload();
  await expect(board(page)).toBeVisible();
  await expect(endWindow(page)).toBeVisible({ timeout: 2000 });
});
