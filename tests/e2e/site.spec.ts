import { expect, test } from "@playwright/test";
import { bubble, fake, fen, login, move, myTurn, startGame } from "./helpers";
import { solve } from "./puzzles";
import { sample } from "./report";

test("без пароля закрыты страницы и API", async ({ page, request }) => {
  for (const path of ["/", "/puzzles", "/settings", "/review?id=abc"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  for (const path of ["/api/games", "/api/games?active=1", "/api/puzzles", "/api/settings", "/api/lessons", "/api/levels", "/api/skills", "/api/training/threats", "/api/training/board", "/api/coach/status"]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
  for (const path of ["/api/coach/move", "/api/coach/chat", "/api/coach/review"]) {
    expect((await request.post(path, { data: {} })).status(), path).toBe(401);
  }
  // Тренер встречает уже на экране входа.
  expect((await request.get("/coach/hello.webp", { maxRedirects: 0 })).status()).toBe(200);
  const forged = await request.get("/api/games", { headers: { Cookie: `coach_session=${Date.now() + 1e9}.подделка` } }).catch(() => null);
  if (forged) expect(forged.status()).toBe(401);
});

test("неверный пароль и ограничение попыток", async ({ request }) => {
  const headers = { "x-forwarded-for": "203.0.113.7" };
  for (let i = 0; i < 8; i++) {
    expect((await request.post("/api/login", { data: { password: "nope" }, headers })).status()).toBe(401);
  }
  expect((await request.post("/api/login", { data: { password: "test-password" }, headers })).status()).toBe(429);
});

test.describe("после входа", () => {
  test.beforeEach(async ({ page }) => {
    await fake("ok");
    await login(page);
  });

  for (const mode of ["lies", "empty", "down", "slow"] as const) {
    test(`сбой ИИ «${mode}»: партия идёт на готовых фразах`, async ({ page }) => {
      await startGame(page);
      await myTurn(page);
      await fake(mode);
      await move(page, "e2", "e4");
      await myTurn(page);
      await expect(bubble(page)).toContainText(/Мой ответ: /, { timeout: 15_000 });
      await expect(bubble(page)).not.toContainText("ферзь на a8");
    });
  }

  test("зевок попадает в задачи и решается", async ({ page }) => {
    const headers = { "Content-Type": "application/json" };
    const saved = await page.request.post("/api/puzzles", {
      headers,
      data: {
        gameId: "test", fen: "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4",
        solution: ["h5f7"], accepted: [], played: "Nf3", note: "В этой позиции был мат в 1 ход.",
      },
    });
    expect(saved.ok()).toBe(true);
    await page.goto("/puzzles");
    await expect(page.getByText("На сегодня: 1")).toBeVisible();
    await page.getByRole("link", { name: /Задачи из твоих ошибок/ }).click();
    await expect(bubble(page)).toContainText("Найди ход сильнее. В партии был ход");
    await move(page, "h5", "e5", "puzzle");
    // Ферзь e5 под боем: тренер сразу забирает его конём.
    await expect(bubble(page)).toContainText("Не совсем. Ферзь e5 попадает под бой: забираю его конём.");
    await page.getByRole("button", { name: "Отменить" }).click();
    await move(page, "h5", "f7", "puzzle");
    await expect(bubble(page)).toContainText("Теперь правильно! Это мат!");
    await expect(page.getByText("Задача скоро вернётся")).toBeVisible();
  });

  test("тренажёр угроз: прогресс лежит на сервере, неверный не принимается", async ({ page }) => {
    const progress = () => page.request.get("/api/training/threats").then((answer) => answer.json());
    const put = (data: object) => page.request.put("/api/training/threats", { data }).then((answer) => answer.status());
    expect(await put({ solved: [["abc12"], [], ["xyz34"]] })).toBe(200);
    expect(await put({ solved: ["abc12"] })).toBe(400);
    expect(await progress()).toEqual({ solved: [["abc12"], [], ["xyz34"]] });
    await page.goto("/lessons");
    await expect(page.getByRole("link", { name: /Что задумал соперник/ })).toContainText("Решено: 2");
  });

  test("уровни: прогресс лежит на сервере, неверный не принимается", async ({ page }) => {
    await page.goto("/puzzles");
    await page.getByRole("button", { name: "Пропустить" }).click();
    await page.getByRole("button", { name: "Решать", exact: true }).click();
    await solve(page);
    await expect(page.getByRole("button", { name: "Следующая задача" })).toBeVisible();
    const progress = () => page.request.get("/api/levels").then((answer) => answer.json());
    await expect.poll(async () => (await progress())?.run?.marks).toEqual([true]);

    const saved = await progress();
    const put = (data: object) => page.request.put("/api/levels", { data }).then((answer) => answer.status());
    expect(await put({ ...saved, open: 40 })).toBe(400);
    expect(await put({ ...saved, run: { ...saved.run, marks: Array(11).fill(true) } })).toBe(400);
    expect(await put({})).toBe(400);
    expect(await progress()).toEqual(saved);

    await page.goto("/puzzles");
    await expect(page.getByText("Подход не закончен: сделано 1 из 10")).toBeVisible();
    await page.getByRole("button", { name: "Продолжить", exact: true }).click();
    await expect(bubble(page)).toContainText("Продолжаем: задача 2 из 10");
  });

  test("тренажёр доски: выбор и рекорд лежат на сервере, неверный прогресс не принимается", async ({ page }) => {
    const progress = () => page.request.get("/api/training/board").then((answer) => answer.json());
    const put = (data: object) => page.request.put("/api/training/board", { data }).then((answer) => answer.status());
    expect(await progress()).toEqual({});
    await page.goto("/lessons/board");
    await page.getByText("Чёрные", { exact: true }).click();
    await expect.poll(progress).toEqual({ best: {}, side: "b", labels: true });

    const saved = { best: { "knight-b": { misses: 1, seconds: 70 } }, side: "b", labels: true };
    expect(await put({ ...saved, side: "random" })).toBe(200);
    expect(await put(saved)).toBe(200);
    expect(await put({ ...saved, side: "x" })).toBe(400);
    expect(await put({ ...saved, best: { "knight-b": { misses: -1, seconds: 70 } } })).toBe(400);
    expect(await put({})).toBe(400);
    await page.reload();
    await expect(page.getByRole("button", { name: /Путь коня/ })).toContainText("Лучший результат: 1 ошибка, 1 мин 10 с");
  });

  test("урок: задача с ходом соперника и сохранение прогресса", async ({ page }) => {
    await page.goto("/lessons");
    await page.getByRole("link", { name: /Вилка/ }).click();
    await page.getByRole("button", { name: /Ступень 3,/ }).click();
    await page.getByRole("button", { name: "Решать задачи" }).click();
    await expect(bubble(page)).toContainText("Найди лучший ход");
    expect((await solve(page)).rating).toBeGreaterThanOrEqual(1100);
    await expect(bubble(page)).toContainText("Верно!");
    await expect(page.getByRole("button", { name: "Следующая задача" })).toBeVisible();
    await page.goto("/lessons");
    await expect(page.getByText("Решено: 1")).toBeVisible();
  });

  test("дебют: вариант до конца и партия с этой позиции", async ({ page }) => {
    await page.goto("/openings/italian");
    for (const [from, to] of [["e2", "e4"], ["g1", "f3"], ["f1", "c4"], ["c2", "c3"], ["d2", "d3"], ["e1", "g1"], ["f1", "e1"], ["c4", "b3"]]) {
      await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
      await move(page, from, to, "opening");
    }
    await expect(bubble(page)).toContainText("Готово");
    await page.getByRole("button", { name: "Играть с этой позиции" }).click();
    const again = page.getByRole("button", { name: "Начать новую" });
    if (await again.isVisible().catch(() => false)) await again.click();
    await expect(page).toHaveURL("/");
    await myTurn(page);
    expect(await fen(page)).toMatch(/1BPP1N2.* w /);
  });

  test("отчёт дополняет законченную партию: дата прежняя, навыки засчитаны один раз", async ({ page }) => {
    const { id, summary, ...body } = sample("win");
    expect(summary).toBeNull();
    const url = `/api/games/${id}`;
    const put = async (data: object) => expect((await page.request.put(url, { data })).status()).toBe(200);
    const saved = () => page.request.get(url).then((answer) => answer.json());
    // Как сразу после партии: ходы тренера ещё не оценены.
    await put({ ...body, moves: body.moves.map(({ cls, ...move }) => (move.by === "coach" ? move : { ...move, cls })) });
    const before = await saved();
    await page.goto(`/review?id=${id}`);
    await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await saved()).moves.every((move: { cls?: string }) => move.cls)).toBe(true);
    await expect.poll(async () => Boolean((await saved()).summary)).toBe(true);
    expect((await saved()).updatedAt).toBe(before.updatedAt);

    const skills = () => page.request.get("/api/skills").then((answer) => answer.json());
    await expect.poll(async () => (await skills()).claimed).toEqual([id]);
    const points = (await skills()).points;
    await page.reload();
    await expect(page.getByRole("button", { name: "Смотреть отчёт" })).toBeVisible();
    await page.waitForTimeout(500);
    expect((await skills()).points).toEqual(points);
  });

  test("настройки сохраняются", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText("DeepSeek подключён")).toBeVisible();
    await page.getByLabel("Имя тренера").fill("Борисыч");
    await page.getByLabel("Имя тренера").blur();
    await page.getByRole("switch", { name: /Голос и сообщения тренера/ }).uncheck({ force: true });
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page.getByLabel("Имя тренера")).toHaveValue("Борисыч");
    await expect(page.getByRole("switch", { name: /Голос и сообщения тренера/ })).not.toBeChecked();
  });
});
