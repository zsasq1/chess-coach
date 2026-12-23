import { expect, type Page } from "@playwright/test";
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

/** Лицо тренера: подпись видимого портрета. */
export const face = (page: Page) => page.getByTestId("coach-face").filter({ visible: true }).first();

/** Экран с доской на телефоне: блоки разделяют одинаковые промежутки, кнопки крупные, подписи в одну строку, прокрутки нет. */
export async function expectEven(page: Page, { gap, button }: { gap: number; button: number }, when: string): Promise<void> {
  const seen = await page.locator(".stage").evaluate((stage) => {
    const blocks = [...stage.children].map((node) => node.getBoundingClientRect()).filter((box) => box.height > 0);
    const rows = [...stage.querySelectorAll("button, a")].filter((node) => node.checkVisibility() && !node.closest(".stage-coach, [data-testid=board]"));
    return {
      gaps: blocks.slice(1).map((box, i) => box.top - blocks[i].bottom),
      heights: rows.map((node) => node.getBoundingClientRect().height),
      lines: rows.map((node) => {
        const text = document.createRange();
        text.selectNodeContents(node);
        return text.getBoundingClientRect().height;
      }),
      below: innerHeight - blocks.at(-1)!.bottom,
      scroll: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
    };
  });
  expect(seen.gaps, when).toHaveLength(3);
  expect(Math.max(...seen.gaps) - Math.min(...seen.gaps), `${when}: промежутки одинаковые, ${seen.gaps}`).toBeLessThanOrEqual(2);
  expect(Math.min(...seen.gaps), `${when}: промежутки`).toBeGreaterThanOrEqual(gap);
  expect(Math.min(...seen.heights), `${when}: высота кнопок`).toBeGreaterThanOrEqual(button);
  expect(Math.max(...seen.lines), `${when}: подпись в одну строку`).toBeLessThan(32);
  expect(seen.below, `${when}: низ`).toBeGreaterThanOrEqual(gap);
  expect(seen.scroll, `${when}: прокрутка`).toEqual([0, 0]);
}

/** Ждём, пока снова наступит ход игрока. */
export async function myTurn(page: Page, color: "w" | "b" = "w"): Promise<void> {
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", new RegExp(` ${color} `));
  await expect(page.getByRole("button", { name: "Подсказка" })).toBeEnabled();
}

/** На телефоне «Сдаться» лежит в меню разделов, а чат открывается строкой под доской. */
async function openSheet(page: Page, name: "Разделы" | "Чат"): Promise<void> {
  const button = page.getByRole("button", { name, exact: true });
  if (await button.isVisible()) await button.click();
}

export async function resign(page: Page): Promise<void> {
  await openSheet(page, "Разделы");
  await page.getByRole("button", { name: "Сдаться" }).click();
  await page.getByRole("button", { name: "Сдаться" }).click();
}

export async function askCoach(page: Page, question: string): Promise<void> {
  await openSheet(page, "Чат");
  await page.getByLabel("Вопрос тренеру").filter({ visible: true }).fill(question);
  await page.getByRole("button", { name: "Спросить" }).click();
}

export async function finishActiveGame(page: Page): Promise<void> {
  const start = page.getByRole("button", { name: "Начать партию" });
  await expect(start.or(page.getByRole("button", { name: "Вернуть ход" })).first()).toBeVisible();
  if (await start.isVisible()) return;
  await resign(page);
  await page.getByRole("button", { name: "Новая партия" }).click();
}

export async function startGame(page: Page, side: "Белые" | "Чёрные" = "Белые"): Promise<void> {
  await finishActiveGame(page);
  await page.getByText(side, { exact: true }).click();
  await page.getByRole("button", { name: "Начать партию" }).click();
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
