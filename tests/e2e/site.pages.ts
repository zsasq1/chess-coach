import { expect, test, type Page } from "@playwright/test";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { READY_SOURCE } from "../../lib/look-source";
import { askCoach, backButton, bubble, calm, closeEnd, face, fen, gameEnd, move, myTurn, newGame, resign, undoButton } from "./helpers";
import { solve } from "./puzzles";
import { expectStage, PHONES } from "./stage";

/** Вместо настоящего DeepSeek отвечает имитация; ключ «плохой» он не принимает. */
async function fakeDeepSeek(page: Page): Promise<void> {
  await page.route("https://api.deepseek.com/**", async (route) => {
    const request = route.request();
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.headers().authorization !== "Bearer sk-good-key-123") {
      return route.fulfill({ status: 401, headers, json: { error: { message: "bad key" } } });
    }
    if (request.url().endsWith("/models")) return route.fulfill({ headers, json: { object: "list", data: [] } });
    const answer = await fetch(process.env.FAKE_URL!, { method: "POST", body: request.postData() });
    await route.fulfill({
      status: answer.status,
      headers: { ...headers, "Content-Type": answer.headers.get("content-type")! },
      body: Buffer.from(await answer.arrayBuffer()),
    });
  });
}

test("партия без сервера: игра, сохранение, сдача, разбор, счёт", async ({ page, isMobile }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /PPPPPPPP/);
  await myTurn(page);
  await expect(bubble(page)).toContainText(/Мой ответ: /);

  const position = await fen(page);
  await page.waitForTimeout(400);
  await page.reload();
  await myTurn(page);
  expect(await fen(page)).toBe(position);

  await resign(page);
  await (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" }).click();
  await expect(page.getByRole("heading", { name: "Отчёт о партии" })).toBeVisible();
  await expect(page.getByText("серьёзных ошибок в ней нет")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible();

  await page.goto("./games/");
  await expect(page.getByText("Поражение", { exact: true })).toBeVisible();
  await page.goto("./");
  await newGame(page);
  await expect(page.getByTitle("Счёт всех партий").first()).toContainText(isMobile ? "Ты 0.0 : 1.0" : "1.0", { useInnerText: true });
  expect(problems).toEqual([]);
});

test("ключ DeepSeek: неверный не принимается, с верным тренер говорит и отвечает", async ({ page }) => {
  await fakeDeepSeek(page);
  await page.goto("./settings/");
  await page.getByLabel("Ключ DeepSeek").fill("sk-wrong-key-123");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText("Ключ DeepSeek не подходит")).toBeVisible();
  await page.getByLabel("Ключ DeepSeek").fill("sk-good-key-123");
  await page.getByRole("button", { name: "Подключить" }).click();
  await expect(page.getByText("DeepSeek подключён")).toBeVisible();

  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await expect(bubble(page)).toContainText("Живой тренер: хороший ход");
  await myTurn(page);
  await askCoach(page, "Почему не конь c3?");
  await expect(bubble(page)).toContainText("Конь c3 — отличная мысль");

  await page.goto("./settings/");
  await expect(page.getByText(/потрачено примерно/)).toBeVisible();
  await page.getByRole("button", { name: "Убрать ключ" }).click();
  await expect(page.getByLabel("Ключ DeepSeek")).toBeVisible();
});

test("уроки, дебюты и настройки сохраняются в браузере", async ({ page }) => {
  await page.goto("./lessons/");
  await page.getByRole("link", { name: /Вилка/ }).click();
  // Уровень в «Задачах» ещё не подобран, поэтому предлагается вторая ступень.
  await expect(page.getByRole("button", { name: /Ступень 2,/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Ступень 4,/ }).click();
  await page.getByRole("button", { name: "Решать задачи" }).click();
  expect((await solve(page)).rating).toBeGreaterThanOrEqual(1400);
  // «Верно!» видно уже после первого хода, а эта кнопка — только когда задача решена.
  await expect(page.getByRole("button", { name: "Следующая задача" })).toBeVisible();
  // Тест уходит со страницы за миллисекунды, и браузер обрывает запись. Человек так быстро не успеет.
  await page.waitForTimeout(400);
  await page.goto("./lessons/fork/");
  await expect(page.getByRole("button", { name: /Ступень 4,.* решено 1 из 20/ }), "остаёмся на выбранной ступени").toHaveAttribute("aria-pressed", "true");
  await page.goto("./lessons/");
  await expect(page.getByText("Решено: 1")).toBeVisible();

  await page.goto("./openings/italian/");
  await move(page, "e2", "e4", "opening");
  await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /4P3/);

  await page.goto("./settings/");
  await page.getByLabel("Имя тренера").fill("Борисыч");
  await page.getByLabel("Имя тренера").blur();
  await page.waitForTimeout(400);
  await page.reload();
  await expect(page.getByLabel("Имя тренера")).toHaveValue("Борисыч");

  // Прежнее имя по умолчанию меняется один раз, потом тренера можно так назвать самому.
  const rename = async () => {
    await page.getByLabel("Имя тренера").fill("Семёныч");
    await page.getByLabel("Имя тренера").blur();
    await page.waitForTimeout(400);
  };
  await rename();
  await page.evaluate(() => localStorage.removeItem("coach-renamed"));
  await page.reload();
  await expect(page.getByLabel("Имя тренера")).toHaveValue("Виктор");
  await page.waitForTimeout(400);
  await rename();
  await page.reload();
  await expect(page.getByLabel("Имя тренера")).toBeEnabled();
  await expect(page.getByLabel("Имя тренера")).toHaveValue("Семёныч");
});

test("лицо тренера: машет один раз и не двигается, если движение отключено", async ({ page }) => {
  // Записываем каждый нарисованный кадр: взмах короче секунды и может закончиться раньше, чем догрузится страница.
  await page.addInitScript(() => {
    const frames: number[] = ((window as never as { frames: number[] }).frames = []);
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: number[]) {
      frames.push(args[2] / args[4]);
      return draw.apply(this, args as never);
    } as never;
  });
  const frames = () => page.evaluate(() => (window as never as { frames: number[] }).frames);
  const picture = () => face(page).locator("canvas").evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.goto("./");
  await expect(face(page)).toHaveAttribute("data-mood", "hello");
  await expect.poll(frames, "один взмах").toEqual([0, 1, 2, 3, 4]);
  const last = await picture();
  await page.waitForTimeout(2500);
  expect(await frames(), "анимация не повторяется").toHaveLength(5);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect.poll(frames, "сразу последний кадр").toEqual([4]);
  expect(await picture()).toBe(last);
});

test("доска и фигуры по ссылке на репозиторий", async ({ page }) => {
  // Имитация GitHub: своя картинка вместо чужих.
  const picture = await (await page.request.get("./board/icon-512.png")).body();
  const sets = ["w", "b"].flatMap((color) => [..."pnbrqk"].map((type) => ({ path: `pieces/silver_set/${color}${type}.png` })));
  const headers = { "Access-Control-Allow-Origin": "*" };
  await page.route("https://api.github.com/**", (route) =>
    route.request().url().includes("/repos/someone/pieces/")
      ? route.fulfill({ headers, json: { tree: [{ path: "boards/stone.png" }, ...sets] } })
      : route.fulfill({ status: 404, headers, json: {} }),
  );
  await page.route("https://raw.githubusercontent.com/**", (route) => route.fulfill({ headers, contentType: "image/png", body: picture }));
  const images = () =>
    page.getByTestId("look-preview").evaluate((node) => [node, node.children[7]].map((n) => getComputedStyle(n).backgroundImage).join(" "));

  await page.goto("./settings/");
  await page.getByText("Взять из другого репозитория").click();
  const link = page.getByLabel("Ссылка на репозиторий с картинками");
  const find = page.getByRole("button", { name: "Найти доски и фигуры" });
  await link.fill("https://example.com/a/b");
  await find.click();
  await expect(page.getByText("Нужна ссылка вида")).toBeVisible();
  await link.fill("https://github.com/someone/nothing");
  await find.click();
  await expect(page.getByText("Такого открытого репозитория")).toBeVisible();
  await link.fill("https://github.com/someone/pieces.git");
  await find.click();
  await page.getByLabel("Доска", { exact: true }).selectOption("stone");
  await page.getByText("Фигуры: стандартные").click();
  await page.getByRole("button", { name: "silver set" }).click();
  await expect(page.getByText("Фигуры: silver set")).toBeVisible();
  await expect.poll(images).toMatch(/blob:.* .*blob:/);
  await expect(page.getByRole("status").filter({ hasText: "Загружаю" })).toHaveCount(0);
  await expect(page.getByText("Браузер не дал сохранить")).toHaveCount(0);

  // Вид остаётся после перезагрузки и на доске в партии.
  await page.waitForTimeout(400);
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  const piece = page.locator("#play-square-e2 span[aria-hidden]").first();
  await expect.poll(() => piece.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain("blob:");
  await move(page, "e2", "e4");
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /PPPPPPPP/);

  await page.goto("./settings/");
  await page.getByRole("button", { name: "Вернуть стандартный вид" }).click();
  await expect.poll(images).not.toContain("blob:");
  // Сбрасывается только вид: ссылку заново вводить не нужно.
  await expect(page.getByLabel("Доска", { exact: true }).locator("option")).toHaveText(["Стандартная", "stone"]);
  await page.getByRole("button", { name: "Вернуть готовый список" }).click();
  await expect(page.getByLabel("Доска", { exact: true }).locator("option")).toHaveCount(READY_SOURCE.boards.length + 1);
});

test("готовые доски и фигуры: выбираются без ссылки и остаются после перезагрузки", async ({ page }) => {
  const picture = await (await page.request.get("./board/icon-512.png")).body();
  const asked: string[] = [];
  await page.route("https://api.github.com/**", (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, contentType: "image/png", body: picture });
  });
  const board = () => page.getByTestId("look-preview").evaluate((node) => getComputedStyle(node).backgroundImage);
  const select = page.getByLabel("Доска", { exact: true });

  await page.goto("./settings/");
  await expect(select.locator("option")).toHaveCount(READY_SOURCE.boards.length + 1);
  await page.waitForTimeout(500);
  expect(asked, "пока ничего не выбрали, с GitHub ничего не качаем").toEqual([]);

  await select.selectOption("dark_wood.png");
  await expect.poll(board).toContain("blob:");
  expect(asked).toEqual([`https://raw.githubusercontent.com/${READY_SOURCE.repo}/${READY_SOURCE.ref}/boards/dark_wood.png`]);
  await page.getByText("Фигуры: стандартные").click();
  await page.getByRole("button", { name: "neo wood" }).click();
  await expect(page.getByText("Фигуры: neo wood")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Загружаю" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Фигуры: neo wood")).toBeVisible();
  await expect(select).toHaveValue("dark_wood.png");
  await expect.poll(board).toContain("blob:");

  await page.getByRole("button", { name: "Вернуть стандартный вид" }).click();
  await expect(page.getByText("Фигуры: стандартные")).toBeVisible();
  await expect(select.locator("option")).toHaveCount(READY_SOURCE.boards.length + 1);
  await page.reload();
  await expect(select).toHaveValue("");
});

test("живой голос: подменённый файл не принимается, игра идёт дальше с голосом браузера", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Playwright не подменяет в WebKit загрузки из фонового потока");
  let answer: "none" | "wrong" = "none";
  // Настоящие файлы весят 147 МБ, поэтому в тесте проверяются только сбои.
  await page.context().route("https://huggingface.co/**", (route) =>
    answer === "none"
      ? route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" }, body: "" })
      : route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: "не тот файл" }),
  );
  await page.goto("./settings/");
  const install = page.getByRole("button", { name: "Скачать живой голос" });
  await install.click();
  await expect(page.getByText("Голос не скачался")).toBeVisible();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  answer = "wrong";
  await install.click();
  await expect(page.getByText("не прошёл проверку")).toBeVisible();
  await expect(install).toBeVisible();

  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await expect(bubble(page)).toContainText("Мой ответ");
});

test("каскад: строки вылетают по очереди, а страница вбок не дёргается", async ({ page }) => {
  for (const path of ["./", "./puzzles/", "./lessons/", "./lessons/fork/", "./lessons/threats/", "./lessons/board/", "./openings/", "./openings/italian/", "./settings/"]) {
    await page.goto(path);
    await page.locator("main .cascade").first().waitFor({ state: "attached" });
    // Запускаем движение заново и смотрим каждый кадр.
    const seen = await page.evaluate(async () => {
      const main = document.querySelector("main")!;
      main.style.display = "none";
      main.getBoundingClientRect();
      main.style.display = "";
      const running = () => document.getAnimations().filter((move) => (move as CSSAnimation).animationName?.startsWith("unfold")).length;
      const started = running();
      let aside = 0;
      const end = performance.now() + 1100;
      while (performance.now() < end) {
        aside = Math.max(aside, document.documentElement.scrollWidth - innerWidth);
        await new Promise(requestAnimationFrame);
      }
      return { started: started > 0, left: running(), aside };
    });
    expect(seen, path).toEqual({ started: true, left: 0, aside: 0 });
  }

  const delays = () => page.locator("main ul.cascade > li").evaluateAll((rows) => rows.map((row) => Math.round(parseFloat(getComputedStyle(row).animationDelay) * 1000)));
  await page.goto("./lessons/");
  expect((await delays()).slice(0, 5)).toEqual([0, 22, 44, 66, 88]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(new Set(await delays())).toEqual(new Set([0]));
});

test("меню телефона: открывается, закрывается и ведёт в разделы", async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const button = page.getByRole("button", { name: "Разделы" });
  const menu = page.getByRole("dialog", { name: "Разделы" });
  // Второй раз — с отключённым движением: меню не должно ждать конца анимации.
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto("./lessons/");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("link")).toHaveText(["Играть", "Боты", "Друзья", "Задачи", "Уроки", "Дебюты", "Партии", "Настройки"]);
    await expect(menu.getByRole("link", { name: "Уроки" })).toHaveAttribute("aria-current", "page");
    expect(await menu.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    // Крестик стоит ровно там же, где были три чёрточки.
    expect(await menu.getByRole("button", { name: "Закрыть" }).boundingBox()).toEqual(await button.boundingBox());

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();

    await button.click();
    await page.mouse.click(340, 20);
    await expect(menu).toHaveCount(0);

    // Раздел, который уже открыт, просто закрывает меню.
    await button.click();
    await menu.getByRole("link", { name: "Уроки" }).click();
    await expect(menu).toHaveCount(0);

    await button.click();
    await menu.getByRole("link", { name: "Настройки" }).click();
    await expect(page).toHaveURL(/\/settings\/$/);
    await expect(page.getByRole("heading", { name: "Настройки" })).toBeVisible();
    await expect(menu).toHaveCount(0);
  }
  if (info.project.name !== "desktop") return;
  // Окно растянули до ширины компьютера: разделы стоят слева, меню больше не держит страницу.
  await button.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "Партии" }).click();
  await expect(page).toHaveURL(/\/games\/$/);
});

/** Незаконченная партия белыми после 1. e4 g6: ферзь на h5 попадёт под удар пешки. */
async function seedGame(page: Page, sans = ["e4", "g6"]): Promise<void> {
  const chess = new Chess();
  const moves = sans.map((san) => {
    const move = chess.move(san);
    const mine = move.color === "w";
    return { uci: move.from + move.to, san, fen: move.after, by: mine ? "player" : "coach", white: 0.5, score: "0.0", ...(mine && { cls: "book", loss: 0 }) };
  });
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
    id: "queen", playerColor: "w", level: 700, startFen: DEFAULT_POSITION, moves, outcome: null, reason: null, opening: null, accuracy: null, summary: null,
    chat: [{ id: "1", from: "coach", text: "Длинная реплика тренера занимает много строк, но доска остаётся на месте. ".repeat(6) }],
  });
}

/** Партия из seedGame после ошибки: 2. Фh5 gxh5. */
const TAKEN = /^rnbqkbnr\/pppppp1p\/8\/7p\/4P3\/8\/PPPP1PPP\/RNB1KBNR w /;

test("ошибка: тренер сразу отвечает на доске, ход можно вернуть или играть дальше", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await seedGame(page);
  await page.reload();
  await myTurn(page);
  const board = page.getByTestId("board");
  const before = (await fen(page))!;
  const playOn = page.getByRole("button", { name: "Играть дальше" });

  await move(page, "d1", "h5");
  await expect(board).toHaveAttribute("data-fen", TAKEN);
  await expect(bubble(page)).toContainText("Зевок");
  await expect(bubble(page)).toContainText("забираю его пешкой");
  await undoButton(page).click();
  await expect(board).toHaveAttribute("data-fen", before);
  await expect(playOn).toHaveCount(0);
  await myTurn(page);

  await move(page, "d1", "h5");
  await expect(board).toHaveAttribute("data-fen", TAKEN);
  // Вопрос об ошибке переживает перезагрузку, пока ученик не решил.
  await page.waitForTimeout(400);
  await page.reload();
  await expect(playOn).toBeVisible();
  await expect(board).toHaveAttribute("data-fen", TAKEN);
  await playOn.click();
  await expect(bubble(page)).toContainText("Хорошо, играем дальше");
  await myTurn(page);
  await expect(board, "второго хода у тренера нет").toHaveAttribute("data-fen", TAKEN);
  await page.waitForTimeout(400);
  await page.reload();
  await myTurn(page);
  await expect(playOn).toHaveCount(0);

  // Кнопку можно и не нажимать: ход на доске тоже значит «играть дальше».
  await undoButton(page).click();
  await expect(board).toHaveAttribute("data-fen", before);
  await move(page, "d1", "h5");
  await expect(board).toHaveAttribute("data-fen", TAKEN);
  await move(page, "b1", "c3");
  await expect(board).toHaveAttribute("data-fen", /2N5/);
  await expect(playOn).toHaveCount(0);
});

for (const { width, height, control } of PHONES) {
  test(`партия на телефоне: всё на одном экране, доска стоит на месте, ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await newGame(page);
    await myTurn(page);
    const board = await page.getByTestId("board").boundingBox();
    expect(board!.width, "доска во всю ширину").toBe(width);
    const steady = async (when: string) => {
      await expectStage(page, control, when);
      expect(await page.getByTestId("board").boundingBox(), when).toEqual(board);
    };
    await steady("начало");
    await askCoach(page, "Почему здесь нельзя сразу пойти ферзём на h5 и напасть на пешку, ведь это похоже на атаку?");
    await expect(page.getByRole("dialog").getByRole("log")).toContainText("Сейчас не могу ответить");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await steady("ответ в чате");
    // Случайное «Сдаться» партию не заканчивает.
    await page.getByRole("button", { name: "Сдаться" }).click();
    await steady("точно сдаться?");
    await page.getByRole("button", { name: "Играть дальше" }).click();
    await expect(page.getByRole("button", { name: "Подсказка" })).toBeEnabled();

    await seedGame(page);
    await page.reload();
    await myTurn(page);
    await expect(bubble(page)).toContainText("Длинная реплика");
    await steady("длинная реплика");
    await page.getByRole("button", { name: "Подсказка" }).click();
    await expect(page.getByRole("button", { name: "Какая фигура?" })).toBeVisible();
    await steady("вторая ступень подсказки");

    await move(page, "d1", "h5");
    await expect(page.getByTestId("board"), "тренер забрал ферзя").toHaveAttribute("data-fen", TAKEN);
    await expect(page.getByRole("button", { name: "Играть дальше" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Чат", exact: true })).toBeVisible();
    await steady("ферзя забрали");
    await backButton(page).click();
    await expect(page.getByRole("button", { name: "Играть дальше" })).toHaveCount(0);
    await steady("просмотр ходов");
    await page.getByRole("button", { name: "К партии" }).click();
    await page.getByRole("button", { name: "Играть дальше" }).click();
    await myTurn(page);
    await expect(page.getByText("Твой ход", { exact: true }).filter({ visible: true })).toBeVisible();
    await steady("играем дальше");

    await calm(page);
    await resign(page);
    await closeEnd(page);
    await expect(page.getByRole("link", { name: "Разобрать партию" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await steady("конец партии");
  });
}

test("под доской: съеденные фигуры, лента ходов и «Сдаться» с подтверждением", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Начать партию" })).toBeVisible();
  await seedGame(page, ["e4", "d5", "exd5", "Qxd5", "Nc3", "Qxg2", "Bxg2", "Bg4"]);
  await page.reload();
  await myTurn(page);
  const won = page.getByTestId("won");
  const lost = page.getByTestId("lost");
  const current = page.getByTestId("moves").locator("[aria-current]");
  await expect(won).toHaveText("Взято у тренера: пешка, ферзь, перевес +8");
  await expect(lost).toHaveText("Потеряно: пешка, пешка");
  expect((await won.boundingBox())!.x, "своя добыча слева").toBeLessThan(40);
  await expect(current).toContainText("g4");

  // При просмотре фигуры считаются на тот ход, который на доске.
  await backButton(page).click();
  await backButton(page).click();
  await expect(current).toContainText("g2");
  await expect(won).toHaveText("Взято у тренера: пешка");
  await expect(lost).toHaveText("Потеряно: пешка, пешка, перевес +1");
  await expect(page.getByRole("button", { name: "Подсказка" })).toBeDisabled();
  await page.getByRole("button", { name: "К партии" }).click();
  await expect(current).toContainText("g4");

  // «Отменить» возвращает и ход, и фигуру.
  await calm(page);
  await page.getByRole("button", { name: "Отменить" }).click();
  await expect(won).toHaveText("Взято у тренера: пешка");

  const give = page.getByRole("button", { name: "Сдаться" });
  const first = (await give.boundingBox())!;
  await give.click();
  const second = (await give.boundingBox())!;
  expect(second.x, "двойное нажатие не сдаёт партию").toBeGreaterThan(first.x + first.width);
  await give.click();
  await closeEnd(page);
  await page.getByRole("button", { name: "Новая партия" }).click();
  await newGame(page);
  await myTurn(page);
  await expect(page.getByRole("button", { name: "Отменить" }), "в новой партии снова обычные кнопки").toBeDisabled();
});

test("с домашнего экрана iPhone: часы и вырез камеры ничего не закрывают", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop", "Края экрана умеет имитировать только Chrome");
  await page.setViewportSize({ width: 393, height: 852 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34 } });
  const button = page.getByRole("button", { name: "Разделы" });
  const menu = page.getByRole("dialog", { name: "Разделы" });
  /** Меню целиком между вырезом и домашней полоской, а размытый фон доходит до самых краёв. */
  const checkMenu = async (path: string) => {
    await button.click();
    for (const item of [menu.getByRole("button", { name: "Закрыть" }), ...(await menu.getByRole("link").all())]) {
      // Пункты ещё съезжаются на места, поэтому ждём.
      await expect.poll(async () => {
        const box = (await item.boundingBox())!;
        return box.y >= 59 && box.y + box.height <= 852 - 34 && box.x >= 0 && box.x + box.width <= 393 && box.height >= 44;
      }, `${path} ${await item.textContent()}`).toBe(true);
    }
    const veil = (await page.getByTestId("veil").boundingBox())!;
    expect(veil.x <= 0 && veil.y <= 0 && veil.x + veil.width >= 393 && veil.y + veil.height >= 852, path).toBe(true);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  };
  for (const path of ["", "friends/", "puzzles/", "lessons/", "lessons/fork/", "lessons/threats/", "lessons/board/", "openings/", "openings/italian/", "games/", "settings/"]) {
    await page.goto(`./${path}`);
    await expect(button).toBeVisible();
    expect((await button.boundingBox())!.y, path).toBeGreaterThanOrEqual(59);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(393);
    // Страницу короче экрана iOS 27 обрезает снизу, и кнопки партии повисают над пустой полосой.
    expect(await page.evaluate(() => document.documentElement.getBoundingClientRect().height), path).toBeGreaterThanOrEqual(852);
    if (path === "games/") expect(await page.evaluate(() => document.documentElement.scrollHeight), path).toBe(852);
    await checkMenu(path);
  }
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await checkMenu("партия");
  await expectStage(page, 56, "партия с домашнего экрана");
  for (const name of ["Сдаться", "Подсказка", "Отменить"]) {
    const box = (await page.getByRole("group", { name: "Кнопки партии" }).getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height, name).toBeLessThanOrEqual(852 - 34);
  }
  // Клавиатура сдвигает верх чата за экран, поэтому последняя реплика стоит у самого поля ввода.
  await page.getByRole("button", { name: "Чат" }).click();
  const chat = page.getByRole("dialog");
  const input = chat.getByRole("textbox", { name: "Вопрос тренеру" });
  await expect.poll(async () => {
    const box = (await input.boundingBox())!;
    return box.y + box.height;
  }).toBeLessThanOrEqual(852 - 34);
  const last = await chat.getByRole("log").locator("> div:not(:empty)").last().boundingBox();
  expect((await input.boundingBox())!.y - (last!.y + last!.height)).toBeLessThan(40);
});

/** iPhone 402×874 с домашнего экрана: Chrome имитирует края, а высоту экрана и сам режим подменяем. */
async function homeScreen(page: Page, top: number, height: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, topMax: top, bottom: 34, bottomMax: 34 } });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
    Object.defineProperty(window, "outerHeight", { get: () => 874 });
  });
  await page.setViewportSize({ width: 402, height });
}

/** Где кончаются кнопки партии, высота документа и насколько страница прокручивается. */
const bottomEdge = (page: Page) =>
  page.evaluate(() => {
    const buttons = document.querySelector("[aria-label='Кнопки партии']")!.getBoundingClientRect();
    const board = document.querySelector("[data-testid=board]")!.getBoundingClientRect();
    const { height } = document.documentElement.getBoundingClientRect();
    return { free: innerHeight - buttons.bottom, board: board.top, height, scroll: document.documentElement.scrollHeight - innerHeight };
  });

const onlyChrome = (browserName: string, project: string) =>
  test.skip(browserName !== "chromium" || project !== "desktop", "Края экрана умеет имитировать только Chrome");

test("с домашнего экрана iPhone: низ экрана не отдали, потом вернули", async ({ page, browserName }, info) => {
  onlyChrome(browserName, info.project.name);
  await homeScreen(page, 62, 812);
  await page.goto("./");
  // Сначала страница просит весь экран: на обрезанной 100lvh остаётся 812, и сама она бы не выросла.
  await expect.poll(() => page.evaluate(() => document.documentElement.getBoundingClientRect().height)).toBe(874);
  await newGame(page);
  await myTurn(page);
  // Не дали: прокручивать нечего, полоска «домой» ниже страницы, и место под неё не нужно.
  await expect(page.locator("html")).toHaveAttribute("data-cut", "");
  await expectStage(page, 56, "без низа экрана", false, undefined, 9);
  const cut = await bottomEdge(page);
  expect(cut).toMatchObject({ height: 812, scroll: 0 });
  expect(cut.free).toBeLessThan(34);

  // Вернулись на сайт: просим снова.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  expect((await bottomEdge(page)).height).toBe(874);

  await page.setViewportSize({ width: 402, height: 874 });
  await expect(page.locator("html")).toHaveAttribute("style", /--view: 874px/);
  await expect(page.locator("html")).not.toHaveAttribute("data-cut");
  await expectStage(page, 56, "весь экран");
  const full = await bottomEdge(page);
  expect(full).toMatchObject({ height: 874, scroll: 0 });
  expect(full.free).toBeGreaterThanOrEqual(34);

  // Клавиатура на iPhone: видно 478, а 100dvh тоже становится 812. Это не обрезка, доска стоит на месте.
  await page.evaluate(() => {
    Object.defineProperty(window, "innerHeight", { get: () => 478 });
    Object.defineProperty(visualViewport!, "height", { get: () => 478 });
  });
  await page.setViewportSize({ width: 402, height: 812 });
  await expect.poll(() => page.evaluate(() => document.documentElement.clientHeight)).toBe(812);
  expect((await bottomEdge(page)).board).toBe(full.board);
  await expect(page.locator("html")).not.toHaveAttribute("data-cut");
});

test("с домашнего экрана iPhone на iOS 26: страница начинается под часами, место под полоску «домой» остаётся", async ({ page, browserName }, info) => {
  onlyChrome(browserName, info.project.name);
  await homeScreen(page, 0, 812);
  await page.goto("./");
  await newGame(page);
  await myTurn(page);
  await expectStage(page, 56, "iOS 26");
  const edge = await bottomEdge(page);
  expect(edge).toMatchObject({ height: 812, scroll: 0 });
  expect(edge.free).toBeGreaterThanOrEqual(34);
});

test("во вкладке браузера высоту экрана никто не подменяет, короткая страница не прокручивается", async ({ page }) => {
  await page.goto("./games/");
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  const seen = await page.evaluate(() => [document.documentElement.getAttribute("style"), document.documentElement.scrollHeight - innerHeight]);
  expect(seen).toEqual([null, 0]);
});
