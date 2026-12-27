import { devices, expect, test as base, type Browser, type Page } from "@playwright/test";
import { callReady, calm, closeEnd, gameEnd, incomingCall, move, settled } from "./helpers";

type Player = { page: Page; name: string; problems: string[] };
/** Сервер на этом же компьютере: сроки короче, а сети между игроками нет. */
const near = process.env.DUO_SERVER?.includes("localhost") ?? false;
const nick = (start: string) => `${start}-${Math.random().toString(36).slice(2, 9)}`;

async function player(browser: Browser, start: string, device: object, baseURL: string): Promise<Player> {
  const context = await browser.newContext({ ...device, baseURL, locale: "ru-RU" });
  if (process.env.DUO_SERVER) await context.addInitScript((url) => Object.assign(window, { FRIENDS_URL: url }), process.env.DUO_SERVER);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  return { page, name: nick(start), problems };
}

const test = base.extend<{ duo: [Player, Player] }>({
  duo: async ({ browser, baseURL }, provide) => {
    const duo = [await player(browser, "Tel", devices["iPhone 15"], baseURL!), await player(browser, "Mac", { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } }, baseURL!)] as [Player, Player];
    await provide(duo);
    for (const { page } of duo) await page.context().close();
  },
});

const button = ({ page }: Player, name: string | RegExp) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const status = ({ page }: Player) => page.getByTestId("table-status");
const board = ({ page }: Player) => page.getByTestId("board");
const sheet = ({ page }: Player) => page.getByRole("dialog", { name: /ызов$/ });

async function enter({ page, name }: Player): Promise<void> {
  await page.goto("./friends/");
  await page.getByLabel("Ник", { exact: true }).fill(name);
  // Пока форма вылетает на место, робот успевает промахнуться.
  await settled(page);
  await page.getByRole("button", { name: "Начать" }).click();
  await expect(page.locator("#my-nick")).toContainText(name);
}
async function befriend(a: Player, b: Player): Promise<void> {
  await Promise.all([enter(a), enter(b)]);
  await a.page.getByLabel("Ник друга").filter({ visible: true }).fill(b.name);
  await button(a, "Позвать").click();
  await b.page.getByRole("group", { name: `${a.name} зовёт в друзья` }).getByRole("button", { name: "Принять" }).click();
  // В новой плохой сети первый обрыв сайт замечает не сразу.
  await expect(a.page.getByRole("listitem", { name: b.name })).toContainText("В сети", { timeout: 20_000 });
  await expect(b.page.getByRole("listitem", { name: a.name })).toContainText("В сети");
}
/** a вызывает и играет белыми. */
async function start(a: Player, b: Player, time = "5 минут"): Promise<void> {
  await button(a, `Вызвать: ${b.name}`).click();
  await sheet(a).getByRole("button", { name: time, exact: true }).last().click();
  await sheet(a).getByRole("radio", { name: "Белыми" }).check({ force: true });
  await sheet(a).getByRole("button", { name: "Играть!" }).click();
  await callReady(incomingCall(b.page));
  await b.page.getByRole("group", { name: new RegExp(a.name) }).getByRole("button", { name: "Принять" }).click();
  await Promise.all([a, b].map((one) => expect(board(one)).toBeVisible()));
  await expect(sheet(a)).toHaveCount(0);
}
/** Ход виден у обоих. Возвращает, за сколько мс он дошёл до друга. */
async function play(me: Player, friend: Player, uci: string): Promise<number> {
  const before = await board(friend).getAttribute("data-fen");
  const seen = friend.page.evaluate((old) => new Promise<number>((done) => {
    const node = document.querySelector("[data-testid=board]")!;
    const check = () => node.getAttribute("data-fen") !== old && done(performance.timeOrigin + performance.now());
    new MutationObserver(check).observe(node, { attributes: true });
    check();
  }), before);
  await me.page.locator(`#play-square-${uci.slice(0, 2)}`).click();
  await me.page.evaluate(() => addEventListener("click", () => Object.assign(window, { tapped: performance.timeOrigin + performance.now() }), { once: true, capture: true }));
  await me.page.locator(`#play-square-${uci.slice(2, 4)}`).click();
  const [at, tapped] = await Promise.all([seen, me.page.evaluate(() => (window as unknown as { tapped: number }).tapped)]);
  const [mine, theirs] = await Promise.all([board(me), board(friend)].map((one) => one.getAttribute("data-fen")));
  expect(theirs, uci).toBe(mine);
  return at - tapped;
}
const clean = (...players: Player[]) => players.forEach(({ name, problems }) => expect(problems, `ошибки на странице ${name}`).toEqual([]));

test("ник, дружба, вызов, партия до мата, рейтинг и отчёт у обоих", async ({ duo: [a, b] }) => {
  await befriend(a, b);
  await start(a, b);
  await expect(status(a)).toContainText("Твой ход");
  await expect(status(b)).toContainText(`Ходит ${a.name}`);
  const line = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"];
  for (const [ply, uci] of line.entries()) await play(ply % 2 ? b : a, ply % 2 ? a : b, uci);

  await expect(status(a)).toContainText("Победа");
  await expect(status(b)).toContainText("Поражение");
  await expect(a.page.getByTestId("rating")).toContainText("800 → 820 (+20)");
  await expect(b.page.getByTestId("rating")).toContainText("800 → 780 (−20)");

  const numbers = await Promise.all([a, b].map(async (one) => {
    const { page } = one;
    // Живая партия длится минуты, и ходы успевают оцениться. Эта сыграна за секунды.
    await page.waitForTimeout(3000);
    const report = (await gameEnd(page)).getByRole("link", { name: "Отчёт о партии" });
    await report.click();
    const tapped = Date.now();
    const row = page.getByText("Точность", { exact: true }).locator("xpath=..");
    await expect(row).toContainText(/\d/);
    return { ms: Date.now() - tapped, texts: (await row.innerText()).match(/[\d.]+/g)! };
  }));
  console.log(`отчёт открылся через, мс: ${numbers.map(({ ms }) => ms).join(", ")}`);
  expect(numbers[0].texts).toHaveLength(2);
  // У каждого свои числа слева, а у друга те же самые справа.
  expect(numbers[0].texts).toEqual(numbers[1].texts.toReversed());
  clean(a, b);
});

test("часы идут одинаково, ничья, реванш с обменом цветов, сдача", async ({ duo: [a, b] }) => {
  await befriend(a, b);
  await start(a, b);
  for (const [ply, uci] of ["d2d4", "d7d5", "c2c4"].entries()) await play(ply % 2 ? b : a, ply % 2 ? a : b, uci);
  await b.page.waitForTimeout(2500);
  const read = async (one: Player, label: string) => (await one.page.getByRole("timer", { name: label }).innerText()).split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  const [mine, theirs] = await Promise.all([read(b, "Мои часы"), read(a, `Часы: ${b.name}`)]);
  expect(mine).toBeLessThan(299);
  expect(Math.abs(mine - theirs)).toBeLessThanOrEqual(1);
  await play(b, a, "e7e6");

  await button(a, "Предложить ничью").click();
  await expect(status(b)).toContainText("Друг предлагает ничью");
  await calm(b.page);
  await button(b, "Принять ничью").click();
  for (const one of [a, b]) await expect(status(one)).toContainText("Ничья");

  // Один зовёт прямо из окна итога, второй уже вернулся к доске.
  const end = await gameEnd(a.page);
  await closeEnd(b.page);
  await end.getByRole("button", { name: "Реванш" }).click();
  await expect(status(b)).toContainText(`${a.name} зовёт на реванш`);
  await calm(b.page);
  await button(b, "Принять реванш").click();
  await expect(end, "началась новая партия").toHaveCount(0);
  await expect(status(b)).toContainText("Твой ход");
  for (const [ply, uci] of ["e2e4", "c7c5"].entries()) await play(ply % 2 ? a : b, ply % 2 ? b : a, uci);
  await button(b, "Сдаться").click();
  await calm(b.page);
  await button(b, "Сдаться").click();
  await expect(status(b)).toContainText("Поражение");
  await expect(status(a)).toContainText("Победа");
  // Обратно к друзьям: счёт встреч уже новый.
  await (await gameEnd(a.page)).getByRole("button", { name: "К друзьям" }).click();
  await button(a, "Посмотреть всё").click();
  await expect(a.page.getByRole("listitem", { name: b.name })).toContainText("1");
  clean(a, b);
});

test("обрыв посреди партии: ход досылается, часы не врут, партия продолжается и после перезагрузки", async ({ duo: [a, b] }) => {
  await befriend(a, b);
  await start(a, b);
  for (const [ply, uci] of ["e2e4", "e7e5"].entries()) await play(ply % 2 ? b : a, ply % 2 ? a : b, uci);
  await a.page.context().setOffline(true);
  await move(a.page, "g1", "f3");
  // Свой ход виден и без связи.
  await expect(board(a)).toHaveAttribute("data-fen", /5N2/);
  await a.page.waitForTimeout(1500);
  await a.page.context().setOffline(false);
  await expect(board(b)).toHaveAttribute("data-fen", /5N2/, { timeout: 20_000 });
  await play(b, a, "b8c6");

  await b.page.reload();
  await expect(board(b)).toHaveAttribute("data-fen", /5N2/);
  await expect(status(b)).toContainText(`Ходит ${a.name}`);
  await play(a, b, "f1b5");
  // Ушёл в другой раздел и вернулся: доска на месте.
  await b.page.getByRole("link", { name: "Задачи" }).filter({ visible: true }).click();
  await b.page.getByRole("region", { name: "Идёт партия" }).getByRole("button", { name: "К доске" }).click();
  await play(b, a, "a7a6");
  clean(b);
});

test("ход заранее и упавший флажок", async ({ duo: [a, b] }) => {
  // На экране меньше минуты не поставить, поэтому время укорачивает сама проверка.
  test.skip(!near, "на настоящем сервере меньше минуты не ставится");
  await a.page.routeWebSocket(process.env.DUO_SERVER!, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => server.send(String(message).replace('"base":300', '"base":6')));
  });
  await befriend(a, b);
  await start(a, b);
  for (const [ply, uci] of ["e2e4", "e7e5"].entries()) await play(ply % 2 ? b : a, ply % 2 ? a : b, uci);
  await move(b.page, "b8", "c6");
  await a.page.locator("#play-square-g1").click();
  await a.page.locator("#play-square-f3").click();
  for (const one of [a, b]) await expect(board(one)).toHaveAttribute("data-fen", /2n5.*5N2.* w /);
  await expect(status(b), "у белых вышло время").toContainText("У друга вышло время", { timeout: 15_000 });
  await expect(status(a)).toContainText("Поражение");
  clean(a, b);
});

test("вызвал и свернул сайт, чтобы написать другу: друг видит вызов, принимает, а партия начинается, когда вернёшься", async ({ duo: [a, b] }) => {
  await befriend(a, b);
  await b.page.goto("about:blank");
  await button(a, `Вызвать: ${b.name}`).click();
  await sheet(a).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(a).getByRole("status")).toContainText("Ждём ответа");
  await a.page.goto("about:blank");

  await b.page.goto("./puzzles/");
  await callReady(incomingCall(b.page));
  await expect(incomingCall(b.page)).toContainText("не в сети");
  await incomingCall(b.page).getByRole("button", { name: "Принять" }).click();
  await expect(b.page.getByRole("region", { name: "Сообщение" })).toContainText(`Партия начнётся, когда ${a.name} вернётся`);
  await expect(b.page).toHaveURL(/puzzles/);

  await a.page.goto("./");
  for (const one of [a, b]) await expect(board(one)).toBeVisible();
  for (const one of [a, b]) await expect(one.page).toHaveURL(/friends/);
  clean(a, b);
});

test("друг ещё не на сайте: вызов ждёт, а партия попадает в «Партии» и на второе устройство", async ({ duo: [a, b], browser, baseURL }) => {
  await befriend(a, b);
  await b.page.goto("about:blank");
  await expect(a.page.getByRole("listitem", { name: b.name })).toContainText("В сети минуту назад", { timeout: 15_000 });
  await button(a, `Вызвать: ${b.name}`).click();
  await sheet(a).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(a)).toContainText("сейчас не в сети");
  // Друг заходит на любую страницу и видит вызов.
  await b.page.goto("./puzzles/");
  const call = b.page.getByRole("region", { name: "Вызов" });
  await expect(call).toContainText(a.name);
  await callReady(incomingCall(b.page));
  await call.getByRole("button", { name: "Принять" }).click();
  for (const one of [a, b]) await expect(board(one)).toBeVisible();
  const white = (await status(a).innerText()).includes("Твой ход") ? a : b;
  const black = white === a ? b : a;
  for (const [ply, uci] of ["f2f3", "e7e5", "g2g4", "d8h4"].entries()) await play(ply % 2 ? black : white, ply % 2 ? white : black, uci);
  await expect(status(black)).toContainText("Победа");

  // Второе устройство: тот же ник по коду, и партия там уже есть.
  await closeEnd(a.page);
  await button(a, "К друзьям").click();
  await a.page.locator("#my-nick").click();
  await button(a, "Показать код").click();
  const code = await a.page.getByText(/^[A-Z0-9]{4} [A-Z0-9]{4}$/).innerText();
  const second = await player(browser, "Pad", devices["iPad Mini"], baseURL!);
  await second.page.goto("./friends/");
  await button(second, "Уже есть ник на другом устройстве").click();
  await second.page.getByLabel("Код", { exact: true }).fill(code);
  await button(second, "Войти").click();
  await expect(second.page.locator("#my-nick")).toContainText(a.name);
  // Без перезагрузки: она оборвала бы движок, который уже оценивает партию.
  await second.page.locator("#menu-button").click();
  await second.page.getByRole("link", { name: "Партии" }).filter({ visible: true }).click();
  await expect(second.page.getByRole("main")).toContainText(b.name);
  clean(a, second);
  await second.page.context().close();
});

test("задержка хода", async ({ duo: [a, b] }) => {
  await befriend(a, b);
  await start(a, b);
  const line = ["g1f3", "g8f6", "f3g1", "f6g8", "b1c3", "b8c6", "e2e4", "e7e5", "d2d3", "d7d6"];
  const all: number[] = [];
  for (const [ply, uci] of line.entries()) all.push(await play(ply % 2 ? b : a, ply % 2 ? a : b, uci));
  const middle = all.toSorted((x, y) => x - y)[5];
  console.log(`ход виден у друга через, мс: ${all.map(Math.round).join(" ")}; обычно ${Math.round(middle)}`);
  expect(middle).toBeLessThan(near ? 120 : 600);
});

test("интернет, где соединение замирает после 16 КБ: длинная партия идёт без остановок", async ({ duo: [a, b] }) => {
  test.skip(!near, "такой интернет есть только у проверки");
  for (const { page } of [a, b]) await page.addInitScript((url) => Object.assign(window, { FRIENDS_URL: url }), process.env.DUO_NARROW!);
  await befriend(a, b);
  await start(a, b);
  // Двадцать ходов без повторения позиции.
  const line = "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7 b1d2 c8b7 b3c2 f8e8 d2f1 e7f8 f1g3 g7g6 a2a4 c7c5 d4d5 c5c4 c1g5 h7h6 g5e3 d7c5 d1d2 h6h5 e3g5 f8e7".split(" ");
  const all: number[] = [];
  for (const [ply, uci] of line.entries()) {
    all.push(await play(ply % 2 ? b : a, ply % 2 ? a : b, uci));
    await a.page.waitForTimeout(150);
  }
  console.log(`в узкой сети ход виден у друга через, мс: ${all.map(Math.round).join(" ")}`);
  expect(Math.max(...all)).toBeLessThan(1500);
  clean(a, b);
});

/** Сколько времени на часах, мс. */
async function clock({ page }: Player, bar: "my-bar" | "rival-bar"): Promise<number> {
  const [minutes, seconds] = (await page.getByTestId(bar).getByRole("timer").innerText()).split(":").map(Number);
  return minutes * 60_000 + seconds * 1000;
}
const network = (shift: number) => process.env.DUO_NARROW!.replace(/\d+(?=\/$)/, (port) => String(Number(port) + shift));
const LINE = "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6b8 d2d4 b8d7".split(" ");

test("самый плохой интернет: соединение замирает почти сразу, а партия идёт и время не теряется", async ({ duo: [a, b] }) => {
  test.skip(!near, "такой интернет есть только у проверки");
  await a.page.addInitScript((url) => {
    Object.assign(window, { FRIENDS_URL: url, offline: 0 });
    new MutationObserver(() => document.querySelector("[data-testid=table-status]")?.textContent?.includes("Нет связи") && (window as unknown as { offline: number }).offline++)
      .observe(document, { subtree: true, childList: true, characterData: true });
  }, network(1));
  await befriend(a, b);
  await start(a, b);
  const all: number[] = [];
  const began = Date.now();
  for (const [ply, uci] of LINE.entries()) {
    all.push(await play(ply % 2 ? b : a, ply % 2 ? a : b, uci));
    await a.page.waitForTimeout(700);
  }
  const took = Date.now() - began;
  console.log(`в самой узкой сети ход виден у друга через, мс: ${all.map(Math.round).join(" ")}`);
  expect(all.toSorted((x, y) => x - y)[Math.floor(all.length / 2)], "обычно ход доходит сразу").toBeLessThan(700);
  expect(Math.max(...all)).toBeLessThan(5000);
  // На двоих потрачено не больше, чем прошло.
  const spent = 600_000 - (await clock(b, "my-bar")) - (await clock(b, "rival-bar"));
  expect(spent).toBeLessThan(took + 1500);
  expect(Math.abs((await clock(a, "my-bar")) - (await clock(b, "rival-bar")))).toBeLessThanOrEqual(1000);
  expect(await a.page.evaluate(() => (window as unknown as { offline: number }).offline), "«Нет связи» ученик не видел").toBe(0);
  clean(b);
});

test("связь пропала посреди своего хода: часы стоят у обоих, а потом идут с того же места", async ({ duo: [a, b] }) => {
  test.skip(!near, "выключить сеть можно только у проверки");
  test.setTimeout(100_000);
  const power = (state: "on" | "off") => fetch(`${network(3).replace("ws:", "http:")}${state}`);
  await a.page.addInitScript((url) => Object.assign(window, { FRIENDS_URL: url }), network(2));
  await befriend(a, b);
  await start(a, b);
  await play(a, b, "e2e4");
  await play(b, a, "e7e5");
  await a.page.waitForTimeout(1500);
  await power("off");
  await expect(status(a)).toContainText("Нет связи, часы стоят", { timeout: 20_000 });
  const stood = await clock(a, "my-bar");
  await expect(a.page.getByTestId("my-bar").getByRole("timer")).not.toHaveAttribute("data-running");
  await expect(status(b)).toContainText(/Друг не на связи.*Часы стоят/, { timeout: 35_000 });
  const seen = await clock(b, "rival-bar");
  expect(Math.abs(seen - stood), "у друга то же время").toBeLessThanOrEqual(9000);
  // Ход без связи: он дождётся её сам.
  await a.page.locator("#play-square-g1").click();
  await a.page.locator("#play-square-f3").click();
  await expect(status(a)).toContainText("Нет связи, часы стоятХод отправится сам");
  expect(await clock(a, "my-bar")).toBe(stood);
  await power("on");
  await expect(board(b)).toHaveAttribute("data-fen", /5N2/, { timeout: 15_000 });
  await expect(status(a)).toContainText(`Ходит ${b.name}`);
  const [mine, theirs] = [await clock(a, "my-bar"), await clock(b, "rival-bar")];
  expect(Math.abs(mine - theirs)).toBeLessThanOrEqual(1000);
  expect(stood - mine, "за всё время без связи ничего не списано").toBeLessThanOrEqual(2000);
  await play(b, a, "b8c6");
  clean(b);
});
