import { expect, test, type Page } from "@playwright/test";
import { buildFacts } from "../../lib/coach/facts";
import { templateComment } from "../../lib/coach/templates";
import { CLASS_LABEL, isBad, type MoveClass } from "../../lib/engine/classify";
import { fenBefore } from "../../lib/game/review";
import { bubble, settled } from "./helpers";
import { putGame, sample } from "./report";

/** Полный экран iPhone 17 Pro и он же, обрезанный снизу: с местом под домашнюю полоску и без него. */
const SCREENS = [
  { height: 874, top: 62, bottom: 34 },
  { height: 812, top: 62, bottom: 34 },
  { height: 812, top: 62, bottom: 0 },
];

type Reply = { cls: MoveClass; text: string };

/** Обычные реплики из настоящих партий: с похвалой и с честным словом о трудной позиции, с угрозой и без неё. */
function replies(): Reply[] {
  const threats = [null, "Я угрожаю поставить мат в 2 хода.", "Я готовлю вилку: ладья c7 с нападением на ладью a7 и короля d7."];
  return (["win", "loss", "long"] as const).map(sample).flatMap((game) =>
    game.moves.flatMap(({ by, uci, fen }, i) => {
      const answered = game.moves[i - 1];
      if (by !== "coach" || !answered || isBad(answered.cls!)) return [];
      return threats.flatMap((text, kind) =>
        // Вилка, о которой надо предупредить, и слово о трудной позиции вместе почти не встречаются.
        (kind === 2 ? [false] : [false, true]).map((hard) => ({
          cls: answered.cls!,
          text: templateComment(buildFacts({
            fen, playerColor: game.playerColor, opening: null, playerPoints: hard ? 0.2 : 0.5, paused: false, hard,
            player: { fenBefore: fenBefore(game, i - 1), uci: answered.uci, cls: answered.cls!, before: { lines: [{ pv: [answered.best!] }] } as never, mistake: null },
            coach: { fenBefore: fenBefore(game, i), uci, threat: text ? { text, arrow: null as never } : null },
          })),
        })),
      );
    }),
  );
}

/** Партия, в которой тренер только что сказал эти слова. */
async function openGame(page: Page, { cls, text }: Reply): Promise<void> {
  const game = sample("long");
  await putGame(page, { ...game, moves: game.moves.slice(0, 41), chat: [{ id: "1", from: "coach", cls, text }], outcome: null, reason: null, accuracy: null, summary: null });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Сдаться" })).toBeVisible();
  await expect(bubble(page)).toContainText(text);
  await settled(page);
}

async function setScreen(page: Page, { height, top, bottom }: (typeof SCREENS)[number]): Promise<void> {
  await page.setViewportSize({ width: 402, height });
  if (page.context().browser()!.browserType().name() === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, topMax: top, bottom, bottomMax: bottom } });
  } else {
    // Края экрана умеет имитировать только Chrome, в Safari задаём сами переменные.
    await page.addInitScript(([top, bottom]) => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.setProperty("--safe-top", `${top}px`);
        document.documentElement.style.setProperty("--safe-bottom", `${bottom}px`);
      });
    }, [top, bottom]);
  }
}

for (const screen of SCREENS) {
  const name = `402×${screen.height}, края ${screen.top}/${screen.bottom}`;

  test(`обычная реплика видна целиком, и портрет не обрезан, ${name}`, async ({ page }) => {
    await setScreen(page, screen);
    const all = replies();
    expect(all.length).toBeGreaterThan(200);
    await openGame(page, all.toSorted((a, b) => b.text.length - a.text.length)[0]);
    // На медленной сети доска и счёт появляются позже портрета.
    for (const late of [page.getByTestId("board"), page.getByTitle("Счёт всех партий").first()]) await expect(late).toBeAttached();

    const seen = await page.locator(".stage").evaluate((stage) => {
      const coach = stage.querySelector(".stage-coach")!;
      const face = coach.querySelector("[data-testid=coach-face]")!.getBoundingClientRect();
      const score = coach.querySelector("[title='Счёт всех партий']")!.getBoundingClientRect();
      const blocks = [...stage.children].map((block) => block.getBoundingClientRect()).filter(({ height }) => height > 0);
      const board = stage.querySelector("[data-testid=board]")!.getBoundingClientRect();
      const end = stage.getBoundingClientRect().bottom;
      // --safe-bottom — формула: число узнаём у пробного элемента.
      const home = stage.appendChild(document.createElement("i"));
      home.style.cssText = "position: absolute; height: var(--safe-bottom)";
      const under = end - home.offsetHeight - blocks.at(-1)!.bottom;
      home.remove();
      return {
        face: { width: face.width, height: face.height, top: face.top - coach.getBoundingClientRect().top, score: score.top - face.bottom },
        gaps: blocks.slice(1).map(({ top }, i) => top - blocks[i].bottom),
        under,
        board: [board.left, board.width],
        scroll: [end - innerHeight, document.documentElement.scrollHeight - innerHeight],
      };
    });
    // Картинка квадратная и заполняет рамку от верхнего края: пока рамка не шире своей высоты, снизу ничего не срезано.
    expect(seen.face.height).toBeGreaterThanOrEqual(72);
    expect(seen.face.width).toBeLessThanOrEqual(seen.face.height + 0.5);
    expect(seen.face.top, "волосы видны").toBeGreaterThanOrEqual(-0.5);
    expect(seen.face.score, "счёт под портретом, а не на нём").toBeGreaterThanOrEqual(-0.5);
    expect(Math.min(...seen.gaps), `промежутки ${seen.gaps}`).toBeGreaterThanOrEqual(6.5);
    expect(Math.max(...seen.gaps) - Math.min(...seen.gaps), `промежутки ${seen.gaps}`).toBeLessThanOrEqual(1);
    expect(seen.under, "внизу не больше обычного промежутка").toBeLessThanOrEqual(seen.gaps[0] + 1);
    expect(seen.board.map(Math.round), "доска во всю ширину").toEqual([0, 402]);
    expect(seen.scroll.map(Math.round)).toEqual([0, 0]);

    const cut = await bubble(page).evaluate((box, replies) => {
      const line = box.querySelector("p")!;
      const label = line.querySelector("span")!;
      return replies.filter(({ label: name, text }) => {
        label.replaceChildren(label.firstElementChild!, name);
        line.replaceChildren(label, text);
        return box.scrollHeight > box.clientHeight;
      });
    }, all.map(({ cls, text }) => ({ label: `${CLASS_LABEL[cls]}.`, text })));
    expect(cut, "реплика прокручивается").toEqual([]);
  });

  test(`длинная реплика показывает целые строки, ${name}`, async ({ page }) => {
    await setScreen(page, screen);
    await openGame(page, { cls: "good", text: "Тренер рассказывает о плане подробно, и всё сразу в облачко не входит. ".repeat(6).trim() });
    const lines = () => bubble(page).evaluate((box) => {
      const { borderTopWidth, borderBottomWidth, paddingTop, paddingBottom, lineHeight } = getComputedStyle(box);
      const [top, bottom] = [box.getBoundingClientRect().top + parseFloat(borderTopWidth) + parseFloat(paddingTop), box.getBoundingClientRect().bottom - parseFloat(borderBottomWidth) - parseFloat(paddingBottom)];
      return { shown: (bottom - top) / parseFloat(lineHeight), more: box.scrollHeight - box.clientHeight };
    });
    const { shown, more } = await lines();
    expect(more).toBeGreaterThan(20);
    expect(shown).toBeGreaterThanOrEqual(3.95);
    expect(Math.abs(shown - Math.round(shown)), `видно строк: ${shown}`).toBeLessThan(0.05);
    // Докрутили до конца: дочитать можно всё.
    await bubble(page).evaluate((box) => box.scrollTo(0, box.scrollHeight));
    expect(await bubble(page).evaluate((box) => Math.abs(box.scrollHeight - box.clientHeight - box.scrollTop))).toBeLessThanOrEqual(1);
  });
}
