import { expect, type Locator, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION } from "chess.js";

export const bubble = (page: Page) => page.getByTestId("coach-bubble");

export async function fake(mode: "ok" | "lies" | "empty" | "down" | "slow"): Promise<void> {
  await fetch(`${process.env.FAKE_URL}/mode`, { method: "POST", body: JSON.stringify({ mode }) });
}

export async function login(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Пароль").fill("test-password");
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function move(page: Page, from: string, to: string, board = "play"): Promise<void> {
  await page.locator(`#${board}-square-${from}`).click();
  await page.locator(`#${board}-square-${to}`).click();
}

export const fen = (page: Page) => page.getByTestId("board").getAttribute("data-fen");

/** Ждём, пока всё вылетит на свои места: до этого размеры и отступы мерить рано. */
export const settled = (page: Page) =>
  page.waitForFunction(() => !document.getAnimations().some((move) => /^(unfold|appear|call-in)/.test((move as CSSAnimation).animationName ?? "")));

/** Лицо тренера: подпись видимого портрета. */
export const face = (page: Page) => page.getByTestId("coach-face").filter({ visible: true }).first();

/** Сколько точек реплики не поместилось в облачко: их видно, только если прокрутить. */
export const hidden = (page: Page) => bubble(page).filter({ visible: true }).evaluate((box) => Math.max(0, box.scrollHeight - box.clientHeight - 1));

/** На телефоне подписи короче. */
export const undoButton = (page: Page) => page.getByRole("button", { name: /^(Вернуть ход|Отменить)$/ });
export const backButton = (page: Page) => page.getByRole("button", { name: /^(Назад|Предыдущий ход)$/ });
export const nextButton = (page: Page) => page.getByRole("button", { name: /^(Вперёд|Следующий ход)$/ });

/** Ждём, пока снова наступит ход игрока. */
export async function myTurn(page: Page, color: "w" | "b" = "w"): Promise<void> {
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", new RegExp(` ${color} `));
  await expect(page.getByRole("button", { name: "Подсказка" })).toBeEnabled();
}

/** Новая кнопка на месте нажатой оживает не сразу: так двойное касание её не заденет. Человек и сам нажмёт позже. */
export const calm = (page: Page) => page.waitForTimeout(550);

export async function resign(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Сдаться" }).click();
  await page.getByRole("button", { name: "Сдаться" }).click();
  await calm(page);
}

/** Останавливает движок: он считает и ходит только после release. */
export async function holdEngine(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const waiting: (() => void)[] = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      waiting.push(() => send.apply(this, args as [unknown]));
    };
    Object.assign(window, {
      releaseEngine: () => {
        Worker.prototype.postMessage = send;
        waiting.forEach((run) => run());
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { releaseEngine(): void }).releaseEngine());
}

/** Окно итога. */
export const endWindow = (page: Page) => page.getByRole("dialog", { name: "Итог партии" });

/** Партия кончилась: ждёт, пока окно итога выйдет само. Первые мгновения оно не слышит нажатий: палец мог ещё идти к доске. */
export async function gameEnd(page: Page): Promise<Locator> {
  const end = endWindow(page);
  await expect(end).toBeVisible();
  await settled(page);
  await calm(page);
  return end;
}

/** Закрывает окно итога: дальше проверяется доска законченной партии. */
export async function closeEnd(page: Page): Promise<void> {
  const end = await gameEnd(page);
  await end.getByRole("button", { name: "Закрыть" }).click();
  await expect(end).toHaveCount(0);
  // На том же месте может оказаться крестик доски, а второе касание подряд сайт не засчитывает.
  await calm(page);
}

/** Вызов от друга: карточка в разделе «Друзья» или плашка поверх другой страницы. */
export const incomingCall = (page: Page) => page.locator("[data-call]");
/** Вызов появился целиком и слышит нажатия. До этого он их не считает: он мог выйти прямо под пальцем. */
export const callReady = (call: Locator) => expect(call, "вызов слышит нажатия").toHaveAttribute("data-ready");

export async function askCoach(page: Page, question: string): Promise<void> {
  // На телефоне чат открывается значком в шапке, на компьютере он всегда рядом с доской.
  const chat = page.getByRole("button", { name: "Чат", exact: true });
  if (await chat.isVisible()) await chat.click();
  await page.getByLabel("Вопрос тренеру").filter({ visible: true }).fill(question);
  await page.getByRole("button", { name: "Спросить" }).click();
}

export async function finishActiveGame(page: Page): Promise<void> {
  const start = page.getByRole("button", { name: "Начать партию" });
  await expect(start.or(undoButton(page)).first()).toBeVisible();
  if (await start.isVisible()) return;
  await resign(page);
  await (await gameEnd(page)).getByRole("button", { name: "Новая партия" }).click();
}

/** Начинает партию с экрана новой партии. Там выбрано «Случайно», поэтому цвет называем сами. */
export async function newGame(page: Page, side: "Белые" | "Чёрные" = "Белые"): Promise<void> {
  await page.getByText(side, { exact: true }).click();
  await expect(page.getByRole("radio", { name: side })).toBeChecked();
  await page.getByRole("button", { name: "Начать партию" }).click();
}

export async function startGame(page: Page, side: "Белые" | "Чёрные" = "Белые"): Promise<void> {
  await finishActiveGame(page);
  await newGame(page, side);
}

/** Незаконченная партия белыми: последним сходил тренер. */
export async function loadGame(page: Page, startFen = DEFAULT_POSITION, sans: string[] = [], says?: string): Promise<void> {
  const chess = new Chess(startFen);
  const moves = sans.map((san) => {
    const move = chess.move(san);
    const mine = move.color === "w";
    return {
      uci: move.from + move.to, san: move.san, fen: move.after, by: mine ? "player" : "coach",
      white: 0.5, score: "0.0", ...(mine && { cls: "good", loss: 0.03 }),
    };
  });
  const response = await page.request.put(`/api/games/${crypto.randomUUID()}`, {
    data: { playerColor: "w", level: 700, startFen, moves, chat: says ? [{ id: "1", from: "coach", text: says }] : [], outcome: null, reason: null, opening: null, accuracy: null },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Расстановка: { e2: "wP", … }. */
export const placement = (position: string) =>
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
export async function expectBoard(page: Page, position: string): Promise<void> {
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", position);
  await expect.poll(() => shown(page), position).toEqual(placement(position));
}
