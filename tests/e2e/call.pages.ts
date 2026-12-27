import { expect, test, type Locator, type Page } from "@playwright/test";
import { friend, FRIENDS, FriendsServer, person } from "./friends-server";
import { callReady as ready, fen, incomingCall as call, move, myTurn, newGame, settled } from "./helpers";

const SIZES = {
  iphone: [{ width: 402, height: 874 }, { width: 375, height: 667 }, { width: 320, height: 568 }],
  desktop: [{ width: 1280, height: 800 }],
};
/** Вызов виден в двух местах: карточкой среди друзей и плашкой поверх любой другой страницы. */
const PLACES = [
  { where: "карточка у друзей", path: "friends/", role: "group", name: "KnightRun вызывает тебя" },
  { where: "плашка на другой странице", path: "lessons/", role: "region", name: "Вызов" },
] as const;
/** Дольше появляться нельзя: человек ждёт, когда можно нажать. */
const LONGEST_MS = 950;
/** Докуда от края карточки достаёт пульс: рамка и мягкий свет от неё. */
const EDGE = 24;

const pawn = (page: Page) => page.getByTestId("call-pawn");
const button = (root: Locator, name: string) => root.getByRole("button", { name, exact: true });
const answers = (server: FriendsServer) => server.asked.map(({ t }) => t).filter((t) => t === "accept" || t === "decline");

async function open(page: Page, path: string): Promise<FriendsServer> {
  const server = new FriendsServer();
  server.friends = FRIENDS();
  await server.start(page);
  await page.goto(`./${path}`);
  await expect.poll(() => server.visits, "подключился").toBeGreaterThan(0);
  if (path === "friends/") await expect(page.getByRole("listitem", { name: "KnightRun" })).toContainText("В сети");
  else if (path) await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return server;
}

/** Что показать на снимке: без пешки, без карточки, без анимаций. */
type Look = "held" | "no-pawn" | "no-call" | "at-rest";
const LOOKS = `
  .held *, .held *::before, .held *::after { animation-play-state: paused !important; }
  .no-pawn [data-testid=call-pawn], .no-pawn [data-testid=call-pawn] * { visibility: hidden !important; transition: none !important; }
  .no-call [data-call] { opacity: 0 !important; transition: none !important; }
  .at-rest *, .at-rest *::before, .at-rest *::after { animation: none !important; }
`;
const mark = (page: Page, names: Look[], on = true) => page.evaluate(([names, on, css]) => {
  if (!document.getElementById("looks")) document.head.append(Object.assign(document.createElement("style"), { id: "looks", textContent: css }));
  for (const name of names) document.documentElement.classList.toggle(name, on);
}, [names, on, LOOKS] as const);
/** Время стоит: анимации на паузе, таймеры не идут. Дальше их двигает seek. */
async function hold(page: Page): Promise<void> {
  await mark(page, ["held"]);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
}
async function release(page: Page): Promise<void> {
  await mark(page, ["held"], false);
  await page.evaluate(() => {
    // То, что seek и beat остановили сами, само и не пойдёт.
    for (const each of document.getAnimations()) if (each.playState === "paused") each.play();
  });
  await page.clock.resume();
}
/** Ставит все анимации в один и тот же миг после прихода вызова. */
const seek = (page: Page, at: number) => page.evaluate((at) => {
  // Доигравшую до конца анимацию страница больше не называет, а нам ещё возвращаться назад.
  const kept = ((window as { kept?: Set<Animation> }).kept ??= new Set());
  // Время тени под прокруткой — это сама прокрутка, её не двигаем.
  for (const each of document.getAnimations()) if (each.timeline === document.timeline) kept.add(each);
  for (const each of kept) {
    if (each.playState === "idle") continue;
    each.pause();
    each.currentTime = at;
  }
}, at);
/** Ставит каждую бесконечную анимацию на долю её круга. Возвращает, сколько их. */
const beat = (page: Page, part: number) => page.evaluate((part) => {
  const endless = document.getAnimations().filter(({ effect }) => effect!.getTiming().iterations === Infinity);
  for (const each of endless) {
    const { delay, duration } = each.effect!.getComputedTiming();
    each.pause();
    // Второй круг: первый мог начаться из другого положения.
    each.currentTime = delay! + Number(duration) * (1 + part);
  }
  return endless.length;
}, part);
/** Через сколько мс кончается появление. 0 — уже кончилось. */
const length = (page: Page) => page.evaluate(() => {
  const root = document.querySelector("[data-call]")!;
  const once = document.getAnimations().filter(({ effect, playState }) => {
    const { target } = effect as KeyframeEffect;
    return playState !== "finished" && effect!.getTiming().iterations !== Infinity && target && (target.contains(root) || root.contains(target) || target.matches("[data-testid=call-pawn]"));
  });
  return Math.max(0, ...once.map(({ effect }) => Number(effect!.getComputedTiming().endTime)));
});

type Clip = { x: number; y: number; width: number; height: number };
const photo = async (page: Page, clip: Clip) => (await page.screenshot({ clip, scale: "css" })).toString("base64");
/** Полоса во всю ширину экрана на высоте карточки: пешка может выбежать и за край. */
async function strip(page: Page): Promise<{ clip: Clip; box: Clip }> {
  const box = (await call(page).first().boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const top = Math.max(0, Math.floor(box.y - 40));
  return { box, clip: { x: 0, y: top, width, height: Math.min(height, Math.ceil(box.y + box.height + 40)) - top } };
}

/** Сравнивает снимки точка за точкой: job получает их краски подряд и ширину. */
async function look<T>(page: Page, photos: string[], job: (shots: Uint8ClampedArray[], width: number, more: Clip) => T, more: Clip = { x: 0, y: 0, width: 0, height: 0 }): Promise<T> {
  return page.evaluate(async ([photos, job, more]) => {
    let width = 0;
    const shots = await Promise.all(photos.map(async (photo) => {
      const image = new Image();
      image.src = `data:image/png;base64,${photo}`;
      await image.decode();
      width = image.width;
      const canvas = Object.assign(document.createElement("canvas"), { width, height: image.height });
      const brush = canvas.getContext("2d")!;
      brush.drawImage(image, 0, 0);
      return brush.getImageData(0, 0, width, image.height).data;
    }));
    return new Function(`return (${job})(...arguments)`)(shots, width, more);
  }, [photos, job.toString(), more] as const);
}

/** Где на снимке пешка: чем он отличается от такого же снимка без неё. Пешку, которую ничем не видно, так и не найти. */
const spot = (page: Page, shown: string, without: string) => look(page, [shown, without], ([a, b], width) => {
  const seen = { left: Infinity, right: -1, top: Infinity, bottom: -1, points: 0 };
  for (let i = 0; i < a.length; i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) < 24) continue;
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
    seen.left = Math.min(seen.left, x);
    seen.right = Math.max(seen.right, x + 1);
    seen.top = Math.min(seen.top, y);
    seen.bottom = Math.max(seen.bottom, y + 1);
    seen.points++;
  }
  return seen.points > 12 ? { ...seen, middle: (seen.left + seen.right) / 2 } : null;
});

/**
 * Насколько карточка открыта в каждом столбце точек: 0 — её там не видно, 1 — она там такая же, как в покое.
 * box — карточка на снимке. Рамка и свет от неё не в счёт: они пульсируют.
 */
const openness = (page: Page, shot: string, rest: string, empty: string, { x, y, width, height }: Clip) => look(page, [shot, rest, empty], ([now, rest, empty], width, box) => {
  const columns: { x: number; open: number }[] = [];
  for (let x = Math.ceil(box.x); x < box.x + box.width; x++) {
    let [lit, all] = [0, 0];
    for (let y = Math.ceil(box.y); y < box.y + box.height; y++) {
      const i = (y * width + x) * 4;
      const away = (one: Uint8ClampedArray, two: Uint8ClampedArray) => Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2]);
      const whole = away(rest, empty);
      if (whole < 9) continue;
      all++;
      lit += Math.max(0, 1 - away(now, rest) / whole);
    }
    if (all > 8) columns.push({ x, open: lit / all });
  }
  return columns;
}, { x: x + EDGE, y: y + EDGE, width: width - 2 * EDGE, height: height - 2 * EDGE });

/** Снимок карточки в покое и того же места без неё. После них анимации начинаются заново. */
async function measures(page: Page, clip: Clip): Promise<{ rest: string; empty: string }> {
  await mark(page, ["no-pawn", "at-rest"]);
  const rest = await photo(page, clip);
  await mark(page, ["no-call"]);
  const empty = await photo(page, clip);
  await mark(page, ["no-pawn", "at-rest", "no-call"], false);
  return { rest, empty };
}
const inside = (box: Clip, clip: Clip): Clip => ({ ...box, x: box.x - clip.x, y: box.y - clip.y });

/** Карточка на виду целиком, а пешки нет. */
async function expectWhole(page: Page, state: string): Promise<void> {
  const { clip, box } = await strip(page);
  const shown = await photo(page, clip);
  await mark(page, ["no-pawn"]);
  const without = await photo(page, clip);
  expect(await spot(page, shown, without), `${state}: пешки не видно`).toBeNull();
  const { rest, empty } = await measures(page, clip);
  const columns = await openness(page, shown, rest, empty, inside(box, clip));
  expect(columns.length, `${state}: карточка отличается от фона`).toBeGreaterThan(box.width / 2);
  expect(columns.filter(({ open }) => open < 0.9), `${state}: карточка открыта целиком`).toEqual([]);
  const size = page.viewportSize()!;
  expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, `${state}: карточка на экране`).toBe(true);
}

/** Касание того, что сейчас под пальцем, как у человека. */
const tap = (page: Page, { x, y }: { x: number; y: number }) => (test.info().project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
const middle = ({ x, y, width, height }: Clip) => ({ x: x + width / 2, y: y + height / 2 });

for (const { where, path, role, name } of PLACES) {
  test(`${where}: пешка бежит слева направо, а вызов открывается за ней`, async ({ page }) => {
    await page.clock.install();
    const server = await open(page, path);
    await hold(page);
    server.invite(server.friends[0]);
    await expect(call(page), "карточка вызова").toHaveCount(1);
    await expect(pawn(page), "пешка").toHaveCount(1);
    const total = await length(page);
    expect(total, "появление заметно").toBeGreaterThan(250);
    expect(total, "появление не тянется").toBeLessThanOrEqual(LONGEST_MS);

    await seek(page, total);
    const { clip, box } = await strip(page);
    const frames: { at: number; shown: string; without: string }[] = [];
    const STEPS = 16;
    for (let i = 0; i < STEPS; i++) {
      const at = (total * i) / STEPS;
      await seek(page, at);
      const shown = await photo(page, clip);
      await mark(page, ["no-pawn"]);
      frames.push({ at: Math.round(at), shown, without: await photo(page, clip) });
      await mark(page, ["no-pawn"], false);
    }
    const { rest, empty } = await measures(page, clip);

    const run: { at: number; pawn: Awaited<ReturnType<typeof spot>>; edge: number; share: number; ahead: number }[] = [];
    for (const { at, shown, without } of frames) {
      const seen = await spot(page, shown, without);
      const columns = await openness(page, without, rest, empty, inside(box, clip));
      const opened = columns.filter(({ open }) => open >= 0.5);
      const edge = opened.at(-1)?.x ?? box.x;
      const front = columns.filter(({ x }) => seen && x > seen.right + 6);
      run.push({ at, pawn: seen, edge, share: opened.length / columns.length, ahead: Math.max(0, ...front.map(({ open }) => open)) });
    }
    const story = run.map(({ at, pawn, edge, share }) => `${at} мс: пешка ${pawn ? Math.round(pawn.middle) : "—"}, открыто до ${Math.round(edge)} (${Math.round(share * 100)}%)`).join("\n");
    const seen = run.flatMap(({ pawn, ...more }) => (pawn ? [{ ...more, pawn }] : []));
    const part = (x: number) => (x - box.x) / box.width;

    expect(run[0].share, `сначала вызова не видно\n${story}`).toBeLessThan(0.1);
    expect(seen.length, `пешку видно почти весь путь\n${story}`).toBeGreaterThanOrEqual(5);
    expect(part(seen[0].pawn.middle), `бежит от левого края\n${story}`).toBeLessThan(0.3);
    expect(part(seen.at(-1)!.pawn.middle), `добегает до правого\n${story}`).toBeGreaterThan(0.7);
    for (const [i, { at, pawn, edge, ahead }] of seen.entries()) {
      expect(pawn.bottom - pawn.top, `${at} мс: пешка маленькая`).toBeLessThan(box.height);
      expect(pawn.right - pawn.left, `${at} мс: пешка маленькая`).toBeLessThan(Math.min(90, box.width / 3));
      if (i) expect(pawn.middle, `${at} мс: пешка не пятится\n${story}`).toBeGreaterThanOrEqual(seen[i - 1].pawn.middle - 1);
      expect(edge, `${at} мс: вызов не обгоняет пешку\n${story}`).toBeLessThanOrEqual(Math.max(box.x + EDGE, pawn.right + 4));
      expect(ahead, `${at} мс: перед пешкой пусто\n${story}`).toBeLessThan(0.3);
      if (part(pawn.middle) > 0.35 && part(pawn.middle) < 0.95) expect(pawn.middle - edge, `${at} мс: вызов идёт следом, а не потом\n${story}`).toBeLessThan(box.width * 0.35);
    }
    for (const [i, { share }] of run.entries()) if (i) expect(share, `открытая часть только растёт\n${story}`).toBeGreaterThanOrEqual(run[i - 1].share - 0.02);
  });

  test(`${where}: пешка убежала, вызов виден целиком, обе кнопки нажимаются`, async ({ page }) => {
    await page.clock.install();
    const server = await open(page, path);
    server.invite(server.friends[0], { color: "w", time: { base: 900, inc: 10 } });
    await expect(page.getByRole(role, { name, exact: true })).toBeVisible();
    await expect(call(page)).toContainText("KnightRun");
    await expect(call(page)).toContainText("15 + 10, на рейтинг, ты играешь чёрными");
    await ready(call(page));
    expect(await length(page), "появление закончилось").toBe(0);
    await hold(page);
    await beat(page, 0);
    await expectWhole(page, "после бега");
    await release(page);

    await button(call(page), "Отклонить").click();
    await expect(call(page), "отклонён").toHaveCount(0);
    await expect.poll(() => answers(server)).toEqual(["decline"]);
    server.invite(server.friends[0]);
    await ready(call(page));
    await button(call(page), "Принять").click();
    await expect.poll(() => answers(server)).toEqual(["decline", "accept"]);
    await expect(page).toHaveURL(/\/friends\/$/);
  });

  test(`${where}: рамка пульсирует без конца, а текст и кнопки стоят`, async ({ page }) => {
    await page.clock.install();
    const server = await open(page, path);
    server.invite(server.friends[0]);
    await ready(call(page));
    await expect(call(page), "вызвавший в сети").toHaveAttribute("data-live");
    const pulses = await page.evaluate(() => document.getAnimations().filter((each) => (each as CSSAnimation).animationName?.startsWith("call-pulse")).map((each) => {
      const { target } = each.effect as KeyframeEffect;
      const service = ["offset", "computedOffset", "easing", "composite"];
      return {
        endless: each.effect!.getTiming().iterations === Infinity, running: each.playState === "running", inCard: target!.closest("[data-call]") !== null,
        moves: [...new Set((each.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame)))].filter((key) => !service.includes(key)),
      };
    }));
    expect(pulses.length, "пульс есть").toBeGreaterThan(0);
    for (const { moves, ...pulse } of pulses) {
      expect(pulse).toEqual({ endless: true, running: true, inCard: true });
      expect(moves.filter((key) => !["transform", "scale", "translate", "opacity"].includes(key)), "остальное дёргало бы страницу").toEqual([]);
    }

    await hold(page);
    const box = (await call(page).boundingBox())!;
    const [left, top] = [Math.max(0, Math.floor(box.x - 14)), Math.max(0, Math.floor(box.y - 14))];
    const size = page.viewportSize()!;
    const clip = { x: left, y: top, width: Math.min(size.width, Math.ceil(box.x + box.width + 14)) - left, height: Math.min(size.height, Math.ceil(box.y + box.height + 14)) - top };
    const PHASES = 8;
    const photos: string[] = [];
    let still = "";
    for (let i = 0; i < PHASES; i++) {
      expect(await beat(page, i / PHASES), "пульс не кончился").toBeGreaterThan(0);
      photos.push(await photo(page, clip));
      const places = await call(page).evaluate((root) => {
        const rects: string[] = [];
        const add = (what: string, all: Iterable<DOMRect>) => { for (const { x, y, width, height } of all) rects.push(`${what}: ${[x, y, width, height].map((n) => n.toFixed(2)).join(" ")}`); };
        for (const node of root.querySelectorAll("button, svg, [data-testid=person-face]")) add(node.textContent || node.tagName, node.getClientRects());
        const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(texts.currentNode);
          add(texts.currentNode.textContent!, range.getClientRects());
        }
        return rects.join("\n");
      });
      still ||= places;
      expect(places, `фаза ${i}/${PHASES}: текст и кнопки на месте`).toBe(still);
    }
    const [border, content] = await look(page, photos, (shots, width, box) => {
      let best = [0, 0];
      for (const a of shots) for (const b of shots) {
        let [border, content] = [0, 0];
        for (let i = 0; i < a.length; i += 4) {
          if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) < 24) continue;
          const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
          const deep = Math.min(x - box.x, y - box.y, box.x + box.width - 1 - x, box.y + box.height - 1 - y);
          if (deep < 8) border++;
          else if (deep >= 24) content++;
        }
        if (border > best[0]) best = [border, content];
      }
      return best;
    }, inside(box, clip));
    // Всё равно что линия толщиной в точку вокруг всей карточки.
    expect(border, "рамка заметно меняется").toBeGreaterThan(2 * (box.width + box.height));
    expect(content, "внутри карточки ничего не мигает").toBe(0);
  });

  test(`${where}: нажатие в миг прихода вызова не считается`, async ({ page }) => {
    const server = await open(page, path);
    server.invite(server.friends[0]);
    await ready(call(page));
    const finger = middle((await button(call(page), "Принять").boundingBox())!);
    server.update(() => { server.challenges = []; });
    await expect(call(page)).toHaveCount(0);

    // Касания в каждом кадре, пока карточка не готова: робот снаружи на занятом компьютере опоздал бы.
    await page.evaluate(({ x, y }) => {
      const seen = { hits: 0, shownAt: 0, readyAt: 0, moving: true, taps: [] as number[] };
      Object.assign(window, { seen });
      addEventListener("click", ({ isTrusted }) => { if (isTrusted) seen.taps.push(performance.now()); }, true);
      const check = () => {
        const root = document.querySelector("[data-call]");
        if (!root) return;
        seen.shownAt ||= performance.now();
        if (seen.readyAt || !root.hasAttribute("data-ready")) return;
        seen.readyAt = performance.now();
        seen.moving = document.getAnimations().some((each) => (each as CSSAnimation).animationName?.startsWith("call-in") && each.playState === "running");
      };
      new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true });
      const press = () => {
        if (seen.readyAt) return;
        const under = document.elementFromPoint(x, y);
        if (under?.closest("[data-call]")) {
          under.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
          seen.hits++;
        }
        requestAnimationFrame(press);
      };
      press();
    }, finger);
    server.invite(server.friends[0]);
    await expect(call(page)).toHaveCount(1);
    await tap(page, finger);
    await expect.poll(async () => answers(server).length || call(page).and(page.locator("[data-ready]")).count(), "готова или уже ответила").toBeGreaterThan(0);
    const seen = await page.evaluate(() => (window as unknown as { seen: { hits: number; shownAt: number; readyAt: number; moving: boolean; taps: number[] } }).seen);
    // Настоящее касание могло и опоздать, тогда оно ничего не говорит.
    if (!seen.readyAt || seen.taps.every((at) => at < seen.readyAt)) expect(answers(server), "сервер ничего не узнал").toEqual([]);
    expect(seen.hits, "под пальцем была карточка, а не то, что за ней").toBeGreaterThan(0);
    expect(seen.moving, "слышит нажатия, когда всё уже на месте").toBe(false);
    expect(seen.readyAt - seen.shownAt, "после появления есть запас").toBeGreaterThan(300);

    await tap(page, finger);
    await expect.poll(() => answers(server), "теперь считается").toEqual(["accept"]);
  });

  test(`${where}: вызов отменили, пока пешка бежит`, async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
    page.on("pageerror", (error) => problems.push(error.message));
    const server = await open(page, path);
    await settled(page);
    /** Где стоит всё, что было на странице до вызова. */
    const places = () => page.getByRole("main").evaluate((main) => [...main.querySelectorAll("h1, h2, button, a, li")].filter((node) => node.getClientRects().length).map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return `${node.textContent}: ${[x, y, width, height].map(Math.round).join(" ")}`;
    }));
    const before = await places();
    for (const later of [0, 200, 500]) {
      server.invite(server.friends[0]);
      await expect(pawn(page), "пешка").toHaveCount(1);
      if (!later) expect(await length(page), "ещё бежит").toBeGreaterThan(0);
      await page.waitForTimeout(later);
      server.update(() => { server.challenges = []; });
      await expect(call(page), `отмена через ${later} мс: карточки нет`).toHaveCount(0);
      await expect(pawn(page), "и пешки тоже").toHaveCount(0);
      await expect(page.getByRole("region", { name: "Ждут твоего ответа" })).toHaveCount(0);
      await expect.poll(places, "страница встала как была").toEqual(before);
    }
    expect(problems, "ошибки в консоли").toEqual([]);
    expect(answers(server)).toEqual([]);
    server.invite(server.friends[0]);
    await ready(call(page));
    await button(call(page), "Принять").click();
    await expect.poll(() => answers(server), "следующий вызов работает").toEqual(["accept"]);
  });

  test(`${where}: без анимаций вызов сразу целиком и не пульсирует`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const server = await open(page, path);
    await page.evaluate(() => {
      const seen = { frames: 0, pawn: 0, moves: [] as string[] };
      Object.assign(window, { seen });
      const watch = () => {
        const root = document.querySelector("[data-call]");
        if (root) {
          seen.frames++;
          const pawn = document.querySelector("[data-testid=call-pawn]");
          if (pawn?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) seen.pawn++;
          for (const each of document.getAnimations()) {
            const { target } = each.effect as KeyframeEffect;
            const { iterations, endTime } = each.effect!.getComputedTiming();
            if (target?.closest("[data-call]") && (iterations === Infinity || Number(endTime) > 20)) seen.moves.push((each as CSSAnimation).animationName ?? "без имени");
          }
        }
        requestAnimationFrame(watch);
      };
      watch();
    });
    server.invite(server.friends[0]);
    await expect(call(page)).toHaveCount(1);
    await expectWhole(page, "сразу");
    await ready(call(page));
    const seen = await page.evaluate(() => (window as unknown as { seen: { frames: number; pawn: number; moves: string[] } }).seen);
    expect(seen.frames).toBeGreaterThan(0);
    expect(seen.pawn, "пешку не видно ни в одном кадре").toBe(0);
    expect([...new Set(seen.moves)], "ничего не движется").toEqual([]);
    await expect(button(call(page), "Отклонить")).toBeEnabled();
    await button(call(page), "Принять").click();
    await expect.poll(() => answers(server)).toEqual(["accept"]);
  });

  test(`${where}: страница не прокручивается вбок ни в одной фазе`, async ({ page }, info) => {
    await page.clock.install();
    const server = await open(page, path);
    await hold(page);
    /** На сколько точек что-нибудь можно увести вбок. */
    const aside = () => page.evaluate(() => {
      const found: string[] = [];
      const page = document.scrollingElement!;
      if (page.scrollWidth > innerWidth) found.push(`страница ${page.scrollWidth - innerWidth}`);
      scrollBy(60, 0);
      if (scrollX) found.push(`страница уехала на ${scrollX}`);
      scrollTo(0, scrollY);
      for (let up = document.querySelector("[data-call]"); up; up = up.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth) found.push(`${up.tagName} ${up.scrollWidth - up.clientWidth}`);
      }
      return found;
    });
    for (const size of SIZES[info.project.name as keyof typeof SIZES]) {
      await page.setViewportSize(size);
      const at = `${size.width}×${size.height}`;
      expect(await aside(), `${at}: до вызова`).toEqual([]);
      server.invite({ ...server.friends[0], name: "Александр-Великий" }, { time: { base: 5400, inc: 30 } });
      await expect(call(page)).toHaveCount(1);
      await expect(pawn(page), "пешка").toHaveCount(1);
      const total = await length(page);
      for (let i = 0; i <= 12; i++) {
        await seek(page, (total * i) / 12);
        expect(await aside(), `${at}: появление ${i}/12`).toEqual([]);
      }
      for (let i = 0; i < 8; i++) {
        expect(await beat(page, i / 8), "пульс идёт").toBeGreaterThan(0);
        expect(await aside(), `${at}: пульс ${i}/8`).toEqual([]);
      }
      const box = (await call(page).boundingBox())!;
      expect(box.x >= 0 && box.x + box.width <= size.width, `${at}: карточка по ширине помещается`).toBe(true);
      server.update(() => { server.challenges = []; });
      await expect(call(page)).toHaveCount(0);
    }
  });
}

const endless = (page: Page) => page.evaluate(() => document.getAnimations().filter(({ effect }) => effect!.getTiming().iterations === Infinity && (effect as KeyframeEffect).target?.closest("[data-call]")).length);

const presence = (server: FriendsServer, name: string, online: boolean) => server.update(() => { server.friends = server.friends.map((each) => (each.name === name ? { ...each, online } : each)); });

test("вызвавшего нет в сети: вызов всё равно виден и пульсирует, а принятый ждёт его", async ({ page }) => {
  const server = await open(page, "friends/");
  server.invite(server.friends[2]);
  const card = page.getByRole("group", { name: "slonoboy вызывает тебя" });
  await expect(card).toContainText("Сейчас не в сети");
  await ready(call(page));
  await expect(call(page)).toHaveAttribute("data-live");
  expect(await endless(page), "пульсирует").toBeGreaterThan(0);

  await button(call(page), "Принять").click();
  await expect.poll(() => answers(server)).toEqual(["accept"]);
  await expect(card.getByRole("status")).toHaveText("Вызов принят. Партия начнётся, когда slonoboy вернётся на сайт");
  await expect(card.getByRole("button")).toHaveText(["Передумать"]);
  await expect(call(page), "ответ дан, пульс стих").not.toHaveAttribute("data-live");
  await expect.poll(() => endless(page)).toBe(0);
  await expect(page.getByText("Открываем доску")).toHaveCount(0);

  server.begin(server.friends[2]);
  await expect(page.getByTestId("board"), "вернулся — партия началась сама").toBeVisible();
});

test("принял вызов и передумал", async ({ page }) => {
  const server = await open(page, "friends/");
  server.invite(server.friends[2]);
  await ready(call(page));
  await button(call(page), "Принять").click();
  await button(call(page), "Передумать").click();
  await expect(call(page)).toHaveCount(0);
  await expect.poll(() => answers(server)).toEqual(["accept", "decline"]);
});

test("вызвавший ушёл из сети и вернулся: карточка на месте, пульсирует, пешка второй раз не бежит", async ({ page }) => {
  const server = await open(page, "friends/");
  server.invite(server.friends[0]);
  await ready(call(page));
  await call(page).evaluate((node) => {
    const runs: string[] = [];
    Object.assign(window, { first: node, runs });
    addEventListener("animationstart", ({ animationName }) => { if (animationName.startsWith("call-in")) runs.push(animationName); }, true);
  });
  for (const round of [1, 2]) {
    presence(server, "KnightRun", false);
    await expect(call(page), `уход ${round}`).toContainText("Сейчас не в сети");
    await expect(call(page)).toHaveAttribute("data-live");
    await expect(call(page)).toHaveAttribute("data-ready");
    presence(server, "KnightRun", true);
    await expect(call(page), `возвращение ${round}`).not.toContainText("Сейчас не в сети");
    expect(await endless(page), "пульс идёт").toBeGreaterThan(0);
  }
  expect(await call(page).evaluate((node) => ({ same: node === (window as unknown as { first: Element }).first, runs: (window as unknown as { runs: string[] }).runs })), "появление не повторяется").toEqual({ same: true, runs: [] });
  await button(call(page), "Принять").click();
  await expect.poll(() => answers(server)).toEqual(["accept"]);
});

test("вызвавший свернул сайт, чтобы написать другу: плашка остаётся, «Принять» запоминается, партия с тренером не прерывается", async ({ page }) => {
  const server = await open(page, "");
  await newGame(page);
  await myTurn(page);
  const before = await fen(page);
  server.invite(server.friends[0]);
  await ready(call(page));
  presence(server, "KnightRun", false);
  await expect(call(page)).toContainText("не в сети");
  await button(call(page), "Принять").click();
  await expect.poll(() => answers(server)).toEqual(["accept"]);
  await expect(call(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Сообщение" })).toContainText("Вызов принят. Партия начнётся, когда KnightRun вернётся на сайт");
  expect(await fen(page), "партия с тренером на месте").toBe(before);
  await expect(page).not.toHaveURL(/friends/);

  server.begin(server.friends[0]);
  await expect(page).toHaveURL(/\/friends\/$/);
});

test("вызвавшего нет в сети: плашка выходит сразу, длинный ник не прячет «не в сети»", async ({ page }) => {
  const server = await open(page, "lessons/");
  server.invite({ ...server.friends[3] });
  await ready(call(page));
  const words = call(page).getByText("не в сети", { exact: true });
  await expect(words).toBeVisible();
  const [note, card] = [(await words.boundingBox())!, (await call(page).boundingBox())!];
  expect(note.x + note.width).toBeLessThanOrEqual(card.x + card.width - 40);
  expect(await words.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
});

test("два вызова сразу: обе карточки на месте и нажимаются", async ({ page }) => {
  const server = await open(page, "friends/");
  server.friends[1].playing = false;
  const [knight, rook] = [server.friends[0], server.friends[1]];
  server.invite(knight);
  server.invite(rook, { time: { base: 180, inc: 2 } });
  const [first, second] = [knight, rook].map(({ name }) => call(page).filter({ hasText: name }));
  await expect(call(page)).toHaveCount(2);
  for (const each of [first, second]) {
    await ready(each);
    await expect(each).toHaveAttribute("data-live");
  }
  const [top, bottom] = [(await first.boundingBox())!, (await second.boundingBox())!];
  expect(bottom.y >= top.y + top.height || bottom.x >= top.x + top.width, "не налезают друг на друга").toBe(true);
  await page.clock.install();
  await hold(page);
  await beat(page, 0);
  await expectWhole(page, "первая из двух");
  await release(page);

  await second.evaluate((node) => Object.assign(window, { second: node }));
  await button(first, "Отклонить").click();
  await expect(first).toHaveCount(0);
  await expect.poll(() => answers(server)).toEqual(["decline"]);
  expect(await second.evaluate((node) => node === (window as unknown as { second: Element }).second && node.hasAttribute("data-ready")), "вторая не появляется заново").toBe(true);
  await button(second, "Принять").click();
  await expect.poll(() => server.asked.filter(({ t }) => t === "decline" || t === "accept")).toMatchObject([{ t: "decline", challenge: "call-1" }, { t: "accept", challenge: "call-2" }]);
});

test("два вызова сразу на другой странице: второй появляется после ответа на первый", async ({ page }) => {
  const server = await open(page, "lessons/");
  server.invite(server.friends[0]);
  server.invite(server.friends[1]);
  await ready(call(page).filter({ hasText: "KnightRun" }));
  await expect(call(page)).toHaveCount(1);
  await button(call(page), "Отклонить").click();
  await ready(call(page).filter({ hasText: "Ladya4" }));
  await expect(call(page)).toHaveCount(1);
  await button(call(page), "Принять").click();
  await expect.poll(() => server.asked.filter(({ t }) => t === "decline" || t === "accept")).toMatchObject([{ t: "decline", challenge: "call-1" }, { t: "accept", challenge: "call-2" }]);
});

for (const path of ["friends/", "lessons/"]) {
  test(`приглашение в друзья не пульсирует и без пешки: ${path}`, async ({ page }) => {
    const server = await open(page, path);
    await page.evaluate(() => {
      const seen = { pawns: 0, moves: [] as string[] };
      Object.assign(window, { seen });
      const watch = () => {
        seen.pawns += document.querySelectorAll("[data-testid=call-pawn], [data-call]").length;
        for (const each of document.getAnimations()) if ((each as CSSAnimation).animationName?.startsWith("call-")) seen.moves.push((each as CSSAnimation).animationName);
        requestAnimationFrame(watch);
      };
      watch();
    });
    server.update(() => { server.requests = [person("ferzi")]; });
    const request = path === "friends/" ? page.getByRole("group", { name: "ferzi зовёт в друзья" }) : page.getByRole("region", { name: "Приглашение в друзья" });
    await expect(request).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { seen: object }).seen)).toEqual({ pawns: 0, moves: [] });
    expect(await request.evaluate((root) => document.getAnimations().filter(({ effect }) => root.contains((effect as KeyframeEffect).target)).length), "стоит спокойно").toBe(0);
    await button(request, "Принять").click();
    await expect.poll(() => server.friends.map(({ name }) => name)).toContain("ferzi");
  });
}

test("вызов посреди партии с тренером: доска на месте и не закрыта, ход делается во время пульса", async ({ page }, info) => {
  await page.clock.install();
  const server = await open(page, "");
  await newGame(page);
  await myTurn(page);
  const board = page.getByTestId("board");
  /** Место доски и клетки, до которых не дотянуться. */
  const seen = () => board.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const closed: string[] = [];
    for (let i = 0; i < 64; i++) {
      const [left, top] = [x + (width / 8) * (i % 8), y + (height / 8) * Math.floor(i / 8)];
      // И самый край клетки: туда могла бы зайти рамка.
      for (const [dx, dy] of [[0.5, 0.5], [0.5, 0.02]]) if (!node.contains(document.elementFromPoint(left + (width / 8) * dx, top + (height / 8) * dy))) closed.push(`${i % 8}:${Math.floor(i / 8)}`);
    }
    return { place: [x, y, width, height].map((n) => n.toFixed(2)).join(" "), closed };
  });
  for (const size of SIZES[info.project.name as keyof typeof SIZES]) {
    await page.setViewportSize(size);
    const before = await seen();
    expect(before.closed, "до вызова доска свободна").toEqual([]);
    await hold(page);
    server.invite(server.friends[0]);
    await expect(pawn(page), "пешка").toHaveCount(1);
    const total = await length(page);
    const states: [string, () => Promise<unknown>][] = [
      ...Array.from({ length: 9 }, (_, i): [string, () => Promise<unknown>] => [`появление ${i}/8`, () => seek(page, (total * i) / 8)]),
      ...Array.from({ length: 8 }, (_, i): [string, () => Promise<unknown>] => [`пульс ${i}/8`, () => beat(page, i / 8)]),
    ];
    const [box, place] = [(await call(page).boundingBox())!, (await board.boundingBox())!];
    const edge = { x: Math.ceil(place.x), y: Math.ceil(place.y), width: Math.floor(place.width), height: 40 };
    for (const [state, go] of states) {
      await go();
      expect(await seen(), `${size.width}×${size.height}, ${state}`).toEqual(before);
      // Тень только темнит клетки. Пешка, рамка и свет от неё добавили бы им зелени.
      // Не с первого раза: после смены размера Safari ещё перерисовывает фигуры начисто.
      await expect.poll(async () => {
        const shown = await photo(page, edge);
        await mark(page, ["no-call"]);
        const without = await photo(page, edge);
        await mark(page, ["no-call"], false);
        return look(page, [shown, without], ([now, clear]) => {
          const green = (all: Uint8ClampedArray, i: number) => all[i + 1] / (all[i] + 1);
          return now.filter((_, i) => i % 4 === 0 && green(now, i) - green(clear, i) > 0.1).length;
        });
      }, `${size.width}×${size.height}, ${state}: на доске ничего не светится`).toBe(0);
    }
    expect(box.y + box.height <= place.y + 1 || box.x >= place.x + place.width, `${size.width}×${size.height}: плашка рядом с доской, а не на ней`).toBe(true);
    server.update(() => { server.challenges = []; });
    await expect(call(page)).toHaveCount(0);
    await release(page);
  }

  server.invite(server.friends[0]);
  await ready(call(page));
  expect(await endless(page), "пульс идёт").toBeGreaterThan(0);
  const start = await fen(page);
  await move(page, "e2", "e4");
  await expect.poll(() => fen(page), "ход сделан").not.toBe(start);
  await myTurn(page);
  await expect(call(page), "вызов ждёт").toBeVisible();
  expect(await endless(page), "и пульсирует").toBeGreaterThan(0);
  expect(answers(server)).toEqual([]);
});

/** Плашка поверх страницы. Карточка в списке друзей — это группа. */
const plaque = (page: Page) => page.getByRole("region", { name: "Вызов", exact: true });
/** Считает, сколько раз на странице появлялась плашка вызова, хотя бы на один кадр. */
async function countPlaques(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const seen = new Set<Element>();
    Object.assign(window, { plaques: seen });
    const PLAQUE = "[aria-label=Вызов]";
    const add = () => document.querySelectorAll(PLAQUE).forEach((node) => seen.add(node));
    add();
    new MutationObserver((changes) => {
      add();
      // Пришла и ушла между двумя проверками: в списке правок она всё равно есть.
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof Element) for (const each of [node, ...node.querySelectorAll("*")]) if (each.matches(PLAQUE)) seen.add(each);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-label"] });
  });
  return () => page.evaluate(() => (window as unknown as { plaques: Set<Element> }).plaques.size);
}
/** Самый маленький телефон, и страница длиннее экрана: много друзей и приглашений. */
async function openLong(page: Page): Promise<FriendsServer> {
  await page.setViewportSize({ width: 320, height: 568 });
  const server = await open(page, "friends/");
  server.update(() => {
    server.friends = [...server.friends, ...["ferzi", "rokirovka", "Peshka_e4"].map((name) => friend(name))];
    server.requests = ["Gambit77", "endshpil", "Zeitnot"].map((name) => person(name));
    server.sent = ["Fianketto", "tsugtsvang"].map((name) => person(name));
  });
  await expect(page.getByRole("group", { name: "Zeitnot зовёт в друзья" })).toBeVisible();
  await settled(page);
  return server;
}
/** Листает страницу и возвращает, где она остановилась. О прокрутке страница узнаёт только в следующем кадре: вызов быстрее не приходит. */
const scroll = (page: Page, y: number) => page.evaluate(async (y) => {
  scrollTo(0, y);
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  return Math.round(scrollY);
}, y);
const BOTTOM = 10_000;

test("открыт полный список друзей: вызов выходит плашкой, «Принять» открывает доску", async ({ page }) => {
  const server = await open(page, "friends/");
  await page.getByRole("button", { name: "Посмотреть всё" }).click();
  await expect(page.getByRole("heading", { name: "Друзья: 5" })).toBeVisible();
  const plaques = await countPlaques(page);
  server.invite(server.friends[0]);
  await expect(plaque(page), "вызов виден").toBeInViewport({ ratio: 1 });
  await ready(plaque(page));
  await expect(plaque(page)).toHaveAttribute("data-live");
  await expect(plaque(page)).toContainText("KnightRun");
  expect(await plaques(), "одна плашка").toBe(1);
  await button(plaque(page), "Принять").click();
  await expect.poll(() => answers(server)).toEqual(["accept"]);
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(plaque(page)).toHaveCount(0);
});

test("страница друзей пролистана: вызов, чья карточка осталась бы выше экрана, выходит плашкой", async ({ page }) => {
  const server = await openLong(page);
  expect(await scroll(page, BOTTOM), "карточка была бы выше экрана").toBeGreaterThan(300);
  const field = page.getByLabel("Ник друга").filter({ visible: true });
  const place = Math.round((await field.boundingBox())!.y);
  server.invite(server.friends[0]);
  await expect(plaque(page), "вызов виден").toBeInViewport({ ratio: 1 });
  await ready(plaque(page));
  expect(Math.abs((await field.boundingBox())!.y - place), "то, что было на экране, стоит на месте").toBeLessThanOrEqual(1);

  // Вернулся наверх: там карточка, вторая такая же поверх не нужна.
  await scroll(page, 0);
  await expect(page.getByRole("group", { name: "KnightRun вызывает тебя" })).toBeInViewport({ ratio: 1 });
  await expect(plaque(page)).toHaveCount(0);

  await scroll(page, BOTTOM);
  server.update(() => { server.challenges = []; });
  server.invite(server.friends[1]);
  await ready(plaque(page));
  await button(plaque(page), "Отклонить").click();
  await expect.poll(() => answers(server)).toEqual(["decline"]);
  await expect(call(page), "ни плашки, ни карточки").toHaveCount(0);
});

test("карточка вызова на экране: плашки нет ни на одном кадре", async ({ page }) => {
  const server = await open(page, "friends/");
  const plaques = await countPlaques(page);
  const card = page.getByRole("group", { name: "KnightRun вызывает тебя" });
  server.invite(server.friends[0]);
  await ready(card);
  await expect(card).toBeInViewport({ ratio: 1 });
  server.update(() => { server.friends[0].online = false; });
  await expect(card).toContainText("Сейчас не в сети");
  server.update(() => { server.friends[0].online = true; });
  await expect(card).not.toContainText("Сейчас не в сети");
  // Второй вызов встаёт под первым.
  server.invite(server.friends[1]);
  await ready(page.getByRole("group", { name: "Ladya4 вызывает тебя" }));
  await page.waitForTimeout(700);
  expect(await plaques()).toBe(0);
});

test("вызов, карточку которого уже видели, плашкой не всплывает: ни при прокрутке, ни в полном списке", async ({ page }) => {
  const server = await openLong(page);
  const plaques = await countPlaques(page);
  const card = page.getByRole("group", { name: "KnightRun вызывает тебя" });
  server.invite(server.friends[0]);
  await ready(card);
  await expect(card).toBeInViewport({ ratio: 1 });

  await scroll(page, BOTTOM);
  await expect(card, "карточка ушла за край").not.toBeInViewport();
  await page.waitForTimeout(700);
  expect(await plaques(), "пролистали").toBe(0);

  await page.getByRole("button", { name: "Посмотреть всё" }).click();
  await expect(page.getByRole("heading", { name: "Друзья: 8" })).toBeVisible();
  await page.waitForTimeout(700);
  expect(await plaques(), "открыли полный список").toBe(0);

  await page.getByRole("button", { name: "Назад" }).click();
  await ready(card);
  expect(await plaques(), "вернулись").toBe(0);
  await button(card, "Принять").click();
  await expect.poll(() => answers(server)).toEqual(["accept"]);
});

test("вызов виден при любой прокрутке: или карточка с кнопкой «Принять», или плашка, но не обе", async ({ page }) => {
  const server = await openLong(page);
  for (const y of [0, 20, 40, 60, 80, 100, 130, 170, 250, 400]) {
    expect(await scroll(page, y)).toBe(y);
    server.invite(server.friends[0]);
    // На странице есть карточка, а поверх может быть и плашка: ждём обе.
    await expect(call(page).first()).toBeAttached();
    await expect.poll(() => call(page).evaluateAll((all) => all.every((each) => each.hasAttribute("data-ready"))), `прокрутка ${y}: готово`).toBe(true);
    const seen = await call(page).evaluateAll((all) => all.map((root) => {
      const accept = [...root.querySelectorAll("button")].find(({ textContent }) => textContent === "Принять")!;
      const { x, y, width, height } = accept.getBoundingClientRect();
      // Кнопку видно и можно нажать за любое место, а не только за край.
      const free = [0.15, 0.5, 0.85].every((part) => accept.contains(document.elementFromPoint(x + width / 2, y + height * part)));
      return { what: root.getAttribute("role") === "group" ? "карточка" : "плашка", free };
    }));
    expect(seen.filter(({ free }) => free), `прокрутка ${y}: ${JSON.stringify(seen)}`).toHaveLength(1);
    server.update(() => { server.challenges = []; });
    await expect(call(page)).toHaveCount(0);
  }
});
