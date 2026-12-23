import { expect, test, type Page } from "@playwright/test";
import { askCoach, bubble, face, fen, move, myTurn, resign } from "./helpers";
import { solve } from "./puzzles";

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

test("партия без сервера: игра, сохранение, сдача, разбор, счёт", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Начать партию" }).click();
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
  await page.getByRole("link", { name: "Разобрать партию" }).click();
  await expect(page.getByRole("heading", { name: "Разбор партии" })).toBeVisible();
  await expect(bubble(page)).toContainText("Серьёзных ошибок не было");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ходы" })).toBeVisible();

  await page.goto("./games/");
  await expect(page.getByText("Поражение")).toBeVisible();
  await page.goto("./");
  await page.getByRole("button", { name: "Начать партию" }).click();
  await expect(page.getByTitle("Счёт всех партий").first()).toContainText("1.0");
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
  await page.getByRole("button", { name: "Начать партию" }).click();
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

test("лицо тренера: машет при встрече, замирает и не двигается, если движение отключено", async ({ page }) => {
  const picture = () => face(page).evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.goto("./");
  await expect(face(page)).toHaveAttribute("data-mood", "hello");
  const empty = await page.evaluate(() => Object.assign(document.createElement("canvas"), { width: 256, height: 256 }).toDataURL());
  await expect.poll(picture).not.toBe(empty);
  const first = await picture();
  await expect.poll(picture, "анимация идёт").not.toBe(first);
  await page.waitForTimeout(4000);
  const last = await picture();
  await page.waitForTimeout(900);
  expect(await picture(), "анимация закончилась").toBe(last);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect.poll(picture).toBe(last);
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
  await page.getByRole("button", { name: "Начать партию" }).click();
  await myTurn(page);
  const piece = page.locator("#play-square-e2 span[aria-hidden]").first();
  await expect.poll(() => piece.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain("blob:");
  await move(page, "e2", "e4");
  await expect(page.getByTestId("board")).not.toHaveAttribute("data-fen", /PPPPPPPP/);

  await page.goto("./settings/");
  await page.getByRole("button", { name: "Вернуть стандартный вид" }).click();
  await expect(link).toBeVisible();
  expect(await images()).not.toContain("blob:");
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
  await page.getByRole("button", { name: "Начать партию" }).click();
  await myTurn(page);
  await move(page, "e2", "e4");
  await expect(bubble(page)).toContainText("Мой ответ");
});

test("с домашнего экрана iPhone: часы и вырез камеры ничего не закрывают", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || info.project.name !== "desktop", "Края экрана умеет имитировать только Chrome");
  await page.setViewportSize({ width: 393, height: 852 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34 } });
  for (const path of ["", "puzzles/", "lessons/", "lessons/fork/", "openings/", "openings/italian/", "games/", "settings/"]) {
    await page.goto(`./${path}`);
    await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
    const main = page.getByRole("main");
    await expect.poll(() => main.evaluate((node) => node.getBoundingClientRect().top), path).toBeGreaterThanOrEqual(59);
    // Подписи разделов целиком на экране, страница не шире экрана.
    expect(await page.evaluate(() => {
      const range = document.createRange();
      return [...document.querySelectorAll("[data-tabs] a")].every((link) => {
        range.selectNodeContents(link);
        const { left, right } = range.getBoundingClientRect();
        return left >= 4 && right <= innerWidth - 4;
      }) && document.documentElement.scrollWidth <= innerWidth;
    }), path).toBe(true);
    // Страницу короче экрана iOS 27 обрезает снизу, и панель разделов повисает над пустой полосой.
    expect(await page.evaluate(() => document.documentElement.getBoundingClientRect().height), path).toBeGreaterThanOrEqual(852);
    if (path === "games/") expect(await page.evaluate(() => document.documentElement.scrollHeight), path).toBe(852);
  }
  await page.goto("./");
  await page.getByRole("button", { name: "Начать партию" }).click();
  await myTurn(page);
  const bar = await page.getByRole("navigation", { name: "Кнопки партии" }).boundingBox();
  expect(Math.round(bar!.y + bar!.height)).toBe(852);
  expect((await page.getByRole("button", { name: "Меню" }).boundingBox())!.y + 52).toBeLessThanOrEqual(852 - 34);
  // Клавиатура сдвигает верх чата за экран, поэтому последняя реплика стоит у самого поля ввода.
  await page.getByRole("button", { name: "Чат" }).click();
  const chat = page.getByRole("dialog");
  const last = await chat.getByRole("log").locator("> div:not(:empty)").last().boundingBox();
  const input = await chat.getByRole("textbox", { name: "Вопрос тренеру" }).boundingBox();
  expect(input!.y - (last!.y + last!.height)).toBeLessThan(40);
});
