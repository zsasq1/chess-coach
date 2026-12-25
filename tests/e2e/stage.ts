import { expect, type Page } from "@playwright/test";

/** Телефоны, на которых проверяем экран с доской: ширина, высота и высота кнопок под доской. */
export const PHONES = [
  { width: 402, height: 874, control: 56 },
  { width: 375, height: 667, control: 48 },
];

/**
 * Партия или тренировка на телефоне: блоки с равными промежутками, крупные кнопки с подписью в одну строку, ничего не прокручивается.
 * below — под экраном есть ещё текст. strip — лента, у кнопок которой своя высота, не меньше 44.
 * least — наименьший промежуток: на обрезанном экране он чуть уже, чтобы реплика вошла целиком. Возвращает место доски, чтобы проверить, что она не сдвинулась.
 */
export async function expectStage(page: Page, control: number, state: string, below = false, strip = "[data-testid=moves]", least = 10): Promise<number[]> {
  const seen = await page.locator(".stage").evaluate((stage, strip) => {
    const box = stage.getBoundingClientRect();
    const { paddingBottom, rowGap } = getComputedStyle(stage);
    // Место под домашней полоской iPhone — не промежуток.
    const home = parseFloat(paddingBottom) - parseFloat(rowGap);
    const blocks = [...stage.children].filter((block) => block.getBoundingClientRect().height > 0);
    const edges = blocks.map((block) => block.getBoundingClientRect());
    const scene = stage.querySelector("[data-testid=board], [data-testid=level-scene], [data-testid=run-result]")!;
    const board = scene.getBoundingClientRect();
    const rows = blocks.slice(blocks.findIndex((block) => block.contains(scene)) + 1);
    const buttons = (root: Element) =>
      [...root.querySelectorAll<HTMLElement>("button, a")].filter((b) => !b.closest("[data-testid=board]") && b.getClientRects().length > 0);
    const lines = (button: Element) => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      let most = 0;
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        most = Math.max(most, new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size);
      }
      return most;
    };
    return {
      gaps: [...edges.map(({ top }, i) => top - (i ? edges[i - 1].bottom : box.top)), box.bottom - home - edges.at(-1)!.bottom],
      low: buttons(stage).filter((b) => b.offsetHeight < 44).map((b) => b.innerText),
      controls: rows.flatMap(buttons).filter((b) => !b.closest(strip)).map((b) => ({ name: b.innerText, height: b.offsetHeight, lines: lines(b), cut: b.scrollWidth > b.clientWidth })),
      board: [board.x, board.y, board.width].map(Math.round),
      overflow: [Math.round(box.bottom) - innerHeight, document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
    };
  }, strip);
  expect(Math.min(...seen.gaps), `${state}: промежутки ${seen.gaps}`).toBeGreaterThanOrEqual(least);
  expect(Math.max(...seen.gaps) - Math.min(...seen.gaps), `${state}: промежутки ${seen.gaps}`).toBeLessThanOrEqual(2);
  expect(seen.low, `${state}: ниже 44`).toEqual([]);
  expect(seen.controls.length, state).toBeGreaterThan(0);
  for (const button of seen.controls) expect(button, state).toEqual({ ...button, height: control, lines: button.name ? 1 : 0, cut: false });
  const [bottom, down, aside] = seen.overflow;
  expect([bottom, below ? 0 : down, aside], `${state}: прокрутка`).toEqual([0, 0, 0]);
  return seen.board;
}
