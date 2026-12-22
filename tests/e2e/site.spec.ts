import { expect, test } from "@playwright/test";
import { bubble, fake, fen, login, move, myTurn, startGame } from "./helpers";

test("без пароля закрыты страницы и API", async ({ page, request }) => {
  for (const path of ["/", "/puzzles", "/settings", "/review?id=abc"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  for (const path of ["/api/games", "/api/games?active=1", "/api/puzzles", "/api/settings", "/api/lessons", "/api/coach/status"]) {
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
    await expect(bubble(page)).toContainText("из твоей партии");
    await move(page, "h5", "e5", "puzzle");
    await expect(bubble(page)).toContainText("Не совсем");
    await page.waitForTimeout(1000);
    await move(page, "h5", "f7", "puzzle");
    await expect(bubble(page)).toContainText("Теперь правильно! Это мат!");
    await expect(page.getByText("Задача скоро вернётся")).toBeVisible();
  });

  test("урок: задача с ходом соперника и сохранение прогресса", async ({ page }) => {
    await page.goto("/lessons");
    await page.getByRole("link", { name: /Вилка/ }).click();
    await page.getByRole("button", { name: "Решать задачи" }).click();
    await expect(bubble(page)).toContainText("Найди лучший ход");
    // Задача 2DChU: чёрные взяли на e6, белые бьют слоном с шахом и вилкой.
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", / w /);
    await move(page, "b3", "e6", "puzzle");
    await expect(page.getByTestId("board")).toHaveAttribute("data-fen", /^2r2k2.* w /);
    await move(page, "e6", "c8", "puzzle");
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

  test("настройки сохраняются", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText("DeepSeek подключён")).toBeVisible();
    await page.getByLabel("Имя тренера").fill("Борисыч");
    await page.getByLabel("Имя тренера").blur();
    await page.getByRole("switch", { name: /Голос тренера/ }).uncheck({ force: true });
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page.getByLabel("Имя тренера")).toHaveValue("Борисыч");
    await expect(page.getByRole("switch", { name: /Голос тренера/ })).not.toBeChecked();
  });
});
