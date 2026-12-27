import { expect, test, type Locator, type Page } from "@playwright/test";
import { CODE, friend, FRIENDS, FriendsServer, HOUR, person } from "./friends-server";
import { callReady, fen, incomingCall, move, myTurn, newGame, settled } from "./helpers";

const SIZES = {
  iphone: [{ width: 402, height: 874 }, { width: 402, height: 812 }, { width: 375, height: 667 }, { width: 320, height: 568 }],
  desktop: [{ width: 1280, height: 800 }, { width: 1280, height: 640 }],
};
const title = (page: Page) => page.getByRole("heading", { name: "Друзья", level: 1 });
const card = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const sheet = (page: Page) => page.getByRole("dialog", { name: /ызов$/ });
const notice = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const types = (server: FriendsServer) => server.asked.map(({ t }) => t).filter((t) => t !== "hello" && t !== "archive");
const last = (server: FriendsServer) => server.asked.filter(({ t }) => t !== "archive").at(-1);

async function open(page: Page, prepare: (server: FriendsServer) => void = () => undefined, path = "friends/"): Promise<FriendsServer> {
  const server = new FriendsServer();
  prepare(server);
  await server.start(page);
  await page.goto(`./${path}`);
  await expect.poll(() => server.visits, "подключился").toBeGreaterThan(0);
  if (path === "friends/") await expect(page.locator("#my-nick")).toBeVisible();
  return server;
}
const withFriends = (server: FriendsServer) => { server.friends = FRIENDS(); };

/** Переход по меню, без перезагрузки. */
async function go(page: Page, name: string): Promise<void> {
  const button = page.locator("#menu-button");
  if (await button.isVisible()) await button.click();
  await page.getByRole("link", { name }).filter({ visible: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Ничего не вылезает вбок, всё нажимается пальцем, подписи кнопок стоят в одну строку и не обрезаны. */
async function expectTidy(page: Page, state: string): Promise<void> {
  await settled(page);
  const seen = await page.evaluate(() => {
    // Мышь попадает и в кнопки поменьше.
    const least = innerWidth < 992 ? 43.5 : 35.5;
    const scope = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.querySelector("main")!;
    const shown = [...scope.querySelectorAll<HTMLElement>("button, a, input:not([type=radio], [type=checkbox])")].filter((node) => node.getClientRects().length > 0 && !node.closest("[inert]"));
    const name = (node: HTMLElement) => `${node.getAttribute("aria-label") ?? node.innerText ?? ""} ${node.id}`.trim();
    const inStrip = (node: HTMLElement) => {
      for (let up = node.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth) return true;
      return false;
    };
    return {
      aside: document.documentElement.scrollWidth - innerWidth,
      low: shown.filter((node) => node.getBoundingClientRect().height < least).map(name),
      out: shown.filter((node) => !inStrip(node) && (node.getBoundingClientRect().left < 0 || node.getBoundingClientRect().right > innerWidth + 0.5)).map(name),
      cut: shown.filter((node) => node.matches(".btn") && (node.scrollWidth > node.clientWidth + 1 || node.offsetHeight > 62)).map(name),
    };
  });
  expect(seen, state).toEqual({ aside: 0, low: [], out: [], cut: [] });
}

const sizesOf = (project: string) => SIZES[project as keyof typeof SIZES];

test("первый вход: ник, занятый ник, пустой список, а после перезагрузки друзья сразу", async ({ page }) => {
  const server = await new FriendsServer().start(page, false);
  server.people = [person("ferzi")];
  await page.goto("./friends/");
  const nick = page.getByLabel("Ник", { exact: true });
  const start = page.getByRole("button", { name: "Начать" });
  await expect(nick).toBeVisible();
  expect(server.visits, "без ника не подключаемся").toBe(0);

  await nick.fill("эд");
  await start.click();
  await expect(page.getByRole("alert").filter({ hasText: "Нужно хотя бы три знака" })).toBeVisible();
  expect(server.visits, "неверный ник не уходит на сервер").toBe(0);

  await nick.fill("Ferzi");
  await start.click();
  await expect(page.getByText("Такой ник уже занят")).toBeVisible();
  await expect(nick, "ник можно поправить").toHaveValue("Ferzi");

  await nick.fill("Эдик-2");
  await nick.press("Enter");
  await expect(page.getByRole("region", { name: "Друзей пока нет" })).toContainText("Эдик-2");
  await expect(page.locator("#my-nick")).toContainText("Твой рейтинг 800");
  expect(await page.evaluate(() => localStorage.getItem("friends-token"))).toBe("secret");

  // Сервер пропал, но список с прошлого раза на месте.
  server.update(() => { server.friends = [friend("KnightRun", { online: true })]; });
  await expect(card(page, "KnightRun")).toContainText("В сети");
  server.down = true;
  await page.reload();
  await expect(card(page, "KnightRun")).toBeVisible();
  await expect(card(page, "KnightRun"), "кто в сети, без сервера неизвестно").toContainText("назад");
});

test("ник с другого устройства открывается по коду", async ({ page }) => {
  const server = await new FriendsServer().start(page, false);
  withFriends(server);
  await page.goto("./friends/");
  await page.getByRole("button", { name: "Уже есть ник на другом устройстве" }).click();
  const code = page.getByLabel("Код", { exact: true });
  await expect(code).toBeFocused();
  await code.fill("AAAA");
  await code.press("Enter");
  await expect(page.getByText("Такого кода нет или он устарел")).toBeVisible();
  await code.fill(`${CODE.slice(0, 4)} ${CODE.slice(4)}`);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.locator("#my-nick")).toContainText("Эдик");
  await expect(card(page, "KnightRun")).toBeVisible();
});

test("свой ник: смена видна сразу, занятый возвращается, код для второго устройства", async ({ page }) => {
  const server = await open(page, (server) => { server.people = [person("ferzi")]; });
  await page.locator("#my-nick").click();
  const me = page.getByRole("dialog", { name: "Твой ник" });
  const field = me.getByLabel("Новый ник");
  await field.fill("ferzi");
  server.mute = true;
  await field.press("Enter");
  await expect(me.getByText("ferzi", { exact: true }), "до ответа сервера").toBeVisible();
  server.release();
  await expect(me.getByText("Такой ник уже занят")).toBeVisible();
  await expect(me.getByText("Эдик", { exact: true })).toBeVisible();
  await field.fill("Эдуард");
  await me.getByRole("button", { name: "Сменить" }).click();
  await expect(me.getByText("Эдуард", { exact: true })).toBeVisible();
  await expect.poll(() => server.me.name).toBe("Эдуард");

  await me.getByRole("button", { name: "Показать код" }).click();
  await expect(me.getByText("K7M2 QXPT")).toBeVisible();
  await expect(me.getByText(/Действует до \d\d:\d\d/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(me).toHaveCount(0);
  await expect(page.locator("#my-nick")).toBeFocused();
});

test("карточки друзей: кто в сети, кто играет, кто давно ушёл; полный список со счётом и «Убрать»", async ({ page }) => {
  const server = await open(page, withFriends);
  await expect(card(page, "KnightRun")).toContainText("790");
  await expect(card(page, "KnightRun")).toContainText("В сети");
  await expect(card(page, "Ladya4")).toContainText("Играет");
  await expect(card(page, "slonoboy")).toContainText("В сети 23 мин назад");
  await expect(card(page, "Бабушка_Лида1945")).toContainText("В сети 11 часов назад");
  await expect(page.getByRole("main").getByRole("listitem").first(), "сначала тот, с кем можно сыграть").toContainText("KnightRun");

  server.update(() => { server.friends[2].online = true; });
  await expect(card(page, "slonoboy"), "зашёл на сайт — видно само").toContainText(/В сети(?! \d)/);

  await page.getByRole("button", { name: "Посмотреть всё" }).click();
  await expect(page.getByRole("heading", { name: "Друзья: 5" })).toBeVisible();
  const row = card(page, "KnightRun");
  await expect(row).toContainText("Счёт 3 : 1, ничьих 2");
  await expect(card(page, "ёжик")).toContainText("Вы ещё не играли");
  await row.getByRole("button", { name: "Ещё: KnightRun" }).click();
  await row.getByRole("button", { name: "Убрать из друзей" }).click();
  await row.getByRole("button", { name: "Оставить" }).click();
  await expect(row, "без подтверждения не убираем").toBeVisible();
  await row.getByRole("button", { name: "Ещё: KnightRun" }).click();
  await row.getByRole("button", { name: "Убрать из друзей" }).click();
  server.mute = true;
  await row.getByRole("button", { name: "Убрать", exact: true }).click();
  await expect(row, "сразу, до ответа сервера").toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Друзья: 4" })).toBeVisible();
  server.refusal = ["bad", "На сервере что-то сломалось"];
  server.release();
  await expect(row, "не вышло — друг вернулся").toBeVisible();
  await expect(notice(page, "Сообщение")).toContainText("На сервере что-то сломалось");
  await page.getByRole("button", { name: "Назад" }).click();
  await expect(title(page)).toBeVisible();
});

test("друг зашёл на сайт: он встаёт первым, и лента показывает именно его", async ({ page }) => {
  const server = await open(page, (server) => { server.friends = FRIENDS().map((one) => ({ ...one, online: false, playing: false })); });
  await settled(page);
  server.update(() => { server.friends[4].online = true; });
  await expect(page.getByRole("main").getByRole("listitem").first()).toContainText("ёжик");
  await expect(card(page, "ёжик")).toBeInViewport({ ratio: 1 });
});

test("добавить друга: сразу в отправленных, ошибка возвращает ник в поле, приглашение можно отозвать", async ({ page }) => {
  const server = await open(page, (server) => { server.people = [person("KnightRun", 790)]; });
  const field = page.getByLabel("Ник друга").filter({ visible: true });
  const sent = page.getByRole("list", { name: "Отправленные приглашения" }).filter({ visible: true });

  await field.fill("Эдик");
  await field.press("Enter");
  await expect(page.getByText("Это твой ник, а нужен ник друга")).toBeVisible();

  server.mute = true;
  await field.fill("Никого");
  await field.press("Enter");
  await expect(sent).toContainText("Никого");
  await expect(field).toHaveValue("");
  server.release();
  await expect(page.getByText("Ника Никого нет")).toBeVisible();
  await expect(sent).toHaveCount(0);
  await expect(field).toHaveValue("Никого");

  // Передумали раньше, чем сервер ответил: приглашение всё равно отзывается.
  server.mute = true;
  await field.fill("knightrun");
  await field.press("Enter");
  await sent.getByRole("button", { name: /Отозвать/ }).click();
  await expect(sent).toHaveCount(0);
  server.release();
  await expect.poll(() => types(server)).toEqual(["add", "add", "remove"]);
  expect(last(server)).toMatchObject({ person: "id-knightrun" });
  await expect(sent).toHaveCount(0);

  await field.fill("KnightRun");
  await field.press("Enter");
  await expect(sent).toContainText("KnightRun");
  server.update(() => { server.sent = []; server.friends = [friend("KnightRun", { online: true })]; });
  await expect(page.getByText("KnightRun теперь у тебя в друзьях")).toBeVisible();
  await expect(card(page, "KnightRun").getByRole("button", { name: /Вызвать/ })).toBeVisible();
});

test("входящее приглашение: принять, отклонить и позвать навстречу — всё сразу", async ({ page }) => {
  const server = await open(page, (server) => {
    server.people = [person("ferzi")];
    server.requests = [person("KnightRun", 790), person("Ladya4"), person("ferzi")];
  });
  server.mute = true;
  await page.getByRole("group", { name: "KnightRun зовёт в друзья" }).getByRole("button", { name: "Принять" }).click();
  await expect(card(page, "KnightRun")).toBeVisible();
  await page.getByRole("group", { name: "Ladya4 зовёт в друзья" }).getByRole("button", { name: "Отклонить" }).click();
  await expect(page.getByRole("group", { name: /Ladya4/ })).toHaveCount(0);
  const field = page.getByLabel("Ник друга").filter({ visible: true });
  await field.fill("Ferzi");
  await field.press("Enter");
  await expect(card(page, "ferzi"), "встречное приглашение сразу делает друзьями").toBeVisible();
  await expect(page.getByRole("region", { name: "Ждут твоего ответа" })).toHaveCount(0);
  server.release();
  await expect(card(page, "KnightRun"), "сервер подтвердил").toContainText(/В сети$|В сети(?! )/);
  await expect(page.getByRole("heading", { name: "Друзья", level: 2 }).locator("..")).toContainText("2");
  expect(types(server)).toEqual(["answer", "answer", "add"]);
});

test("вызов: условия, ожидание, отмена, отказ и начало партии", async ({ page }) => {
  const server = await open(page, withFriends);
  const ask = card(page, "KnightRun").getByRole("button", { name: "Вызвать: KnightRun" });
  await ask.click();
  await expect(sheet(page)).toContainText(/против KnightRun\s*790 В сети/);
  await expect(sheet(page).getByRole("button", { name: "10 минут" }).first()).toHaveAttribute("aria-expanded", "true");
  await expect(sheet(page).getByRole("switch", { name: "На рейтинг" })).toBeChecked();
  await expect(sheet(page).getByRole("radio", { name: "Случайно" })).toBeChecked();
  for (const gone of [/За день/i, /Вариант/, /ссылк/i]) await expect(sheet(page).getByText(gone)).toHaveCount(0);

  await sheet(page).getByRole("button", { name: "3 + 2" }).click();
  await sheet(page).getByRole("switch", { name: "На рейтинг" }).click();
  await sheet(page).getByTitle("Чёрными").click();
  server.mute = true;
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(page).getByRole("status"), "сразу, до ответа сервера").toHaveText(/Ждём ответа/);
  await expect(sheet(page)).toContainText("3 + 2, без рейтинга, ты играешь чёрными");
  expect(last(server)).toMatchObject({ t: "challenge", to: "id-knightrun", time: { base: 180, inc: 2 }, rated: false, color: "b" });

  // Отмена до ответа сервера: вызов всё равно снимается.
  await sheet(page).getByRole("button", { name: "Отменить вызов" }).click();
  await expect(sheet(page).getByRole("button", { name: "Играть!" })).toBeVisible();
  server.release();
  await expect.poll(() => types(server)).toEqual(["challenge", "decline"]);
  await expect.poll(() => server.challenges).toHaveLength(0);
  await expect(sheet(page).getByRole("button", { name: "Играть!" })).toBeVisible();

  // Отказ.
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect.poll(() => server.challenges).toHaveLength(1);
  const refuse = () => {
    const [{ id, to }] = server.challenges.splice(0);
    server.send({ t: "declined", challenge: id, by: to });
    server.update(() => undefined);
  };
  refuse();
  await expect(sheet(page).getByRole("status")).toHaveText("KnightRun сейчас не играет");
  await sheet(page).getByRole("button", { name: "Вызвать снова" }).click();
  await expect(sheet(page).getByRole("status")).toHaveText(/Ждём ответа/);
  await expect.poll(() => server.challenges).toHaveLength(1);
  // Вызов устарел.
  server.update(() => { server.challenges = []; });
  await expect(sheet(page).getByRole("status")).toHaveText(/не отвечает/);
  await sheet(page).getByRole("button", { name: "Изменить" }).click();
  // Сервер отказал.
  server.refusal = ["busy", "Сначала закончи свою партию"];
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(page).getByRole("status")).toHaveText("Сначала закончи свою партию");

  // Окно закрыли, а вызов ждёт: это видно на карточке, об отказе скажет плашка.
  await sheet(page).getByRole("button", { name: "Вызвать снова" }).click();
  await expect.poll(() => server.challenges).toHaveLength(1);
  await sheet(page).getByRole("button", { name: "Закрыть" }).click();
  await expect(sheet(page)).toHaveCount(0);
  const wait = card(page, "KnightRun").getByRole("button", { name: "Ждём ответа: KnightRun" });
  await expect(wait).toBeFocused();
  refuse();
  await expect(notice(page, "Сообщение")).toContainText("KnightRun сейчас не играет");
  await expect(ask).toBeVisible();

  // Друг принял: окно закрывается само.
  await ask.click();
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect.poll(() => server.challenges).toHaveLength(1);
  server.begin(server.friends[0]);
  await expect(sheet(page)).toHaveCount(0);
});

test("друга нет в сети: окно говорит об этом прямо, вызов ждёт", async ({ page }) => {
  const server = await open(page, withFriends);
  await card(page, "slonoboy").getByRole("button", { name: /Вызвать/ }).click();
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(page)).toContainText("slonoboy сейчас не в сети. Вызов подождёт");
  server.update(() => { server.friends[2].online = true; });
  await expect(sheet(page).getByText("сейчас не в сети")).toHaveCount(0);
  await expect(sheet(page)).toContainText("партия начнётся сама");
  await expect(sheet(page).getByRole("status")).toHaveText(/Ждём ответа/);
  // Во время своей партии друг о вызове не узнаёт: ждать нужно её конца.
  server.update(() => { server.friends[2].playing = true; });
  await expect(sheet(page)).toContainText("slonoboy сейчас играет. Вызов подождёт");
});

test("время «На выбор», смена соперника и память о последнем времени", async ({ page }) => {
  const server = await open(page, withFriends);
  await card(page, "KnightRun").getByRole("button", { name: /Вызвать/ }).click();
  const own = sheet(page).getByRole("button", { name: "На выбор" });
  await expect(own).toHaveAttribute("aria-pressed", "false");
  await own.click();
  const minutes = sheet(page).getByRole("slider", { name: "Время на партию" });
  const extra = sheet(page).getByRole("slider", { name: "Прибавка за ход" });
  await minutes.focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await extra.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(minutes).toHaveAttribute("aria-valuetext", "12 минут");
  await expect(extra).toHaveAttribute("aria-valuetext", "3 секунды");
  await expect(sheet(page).getByRole("button", { expanded: true }).first()).toHaveText("12 + 3");
  await minutes.press("Home");
  await expect(minutes).toHaveAttribute("aria-valuetext", "1 минута");
  await minutes.press("End");
  await expect(minutes).toHaveAttribute("aria-valuetext", "180 минут");
  await minutes.press("Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");

  await sheet(page).getByRole("button", { name: "Сменить" }).click();
  await sheet(page).getByRole("button", { name: "Ladya4" }).click();
  await expect(sheet(page).getByRole("region", { name: "Соперник" })).toContainText(/Ladya4\s*1015/);
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect.poll(() => last(server)).toMatchObject({ t: "challenge", to: "id-ladya4", time: { base: 420, inc: 3 }, rated: true, color: "random" });

  await page.reload();
  await card(page, "KnightRun").getByRole("button", { name: /Вызвать/ }).click();
  await expect(sheet(page).getByRole("button", { expanded: true }).first()).toHaveText("7 + 3");
  await expect(own, "свой выбор раскрыт снова").toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "Ladya4").getByRole("button", { name: /Ждём ответа/, includeHidden: true }), "прежний вызов ещё ждёт").toHaveCount(1);
});

test("вызов посреди партии с тренером: доска на месте, можно скрыть, отклонить и принять", async ({ page, isMobile }) => {
  const server = await open(page, withFriends, "");
  await newGame(page);
  await myTurn(page);
  await move(page, "e2", "e4");
  await myTurn(page);
  const position = await fen(page);
  const board = page.getByTestId("board");
  const place = await board.boundingBox();
  server.invite(server.friends[0], { color: "w", time: { base: 900, inc: 10 } });
  const call = notice(page, "Вызов");
  await expect(call.getByRole("alert")).toHaveText(/KnightRun \(790\).*15 \+ 10, на рейтинг, ты играешь чёрными/);
  await settled(page);
  expect(await board.boundingBox(), "доска не сдвинулась").toEqual(place);
  const box = (await call.boundingBox())!;
  if (isMobile) expect(box.y + box.height, "доску не закрывает").toBeLessThanOrEqual(place!.y);
  else expect(box.x, "доску не закрывает").toBeGreaterThanOrEqual(place!.x + place!.width);
  // Партия идёт дальше.
  await move(page, "d2", "d4");
  await expect.poll(() => fen(page)).not.toBe(position);

  await callReady(incomingCall(page));
  await call.getByRole("button", { name: "Скрыть" }).click();
  await expect(call).toHaveCount(0);
  const button = page.locator("#menu-button");
  if (isMobile) {
    await expect(button).toHaveAccessibleName("Разделы. Друзья ждут ответа: 1");
    await button.click();
  }
  await expect(page.getByRole("link", { name: /^Друзья/ }).filter({ visible: true })).toHaveAccessibleName(/ждут ответа: 1$/);
  if (isMobile) await page.keyboard.press("Escape");

  // Новый вызов поверх открытого окна тоже нажимается.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Настройки партии" }).filter({ visible: true }).or(page.getByRole("link", { name: "Настройки", exact: true }).filter({ visible: true })).first().click();
  server.update(() => { server.challenges = []; });
  server.invite(server.friends[0]);
  server.mute = true;
  // Первые мгновения плашка не нажимается: она могла появиться прямо под пальцем.
  await expect(call).toBeVisible();
  await callReady(incomingCall(page));
  await call.getByRole("button", { name: "Отклонить" }).click();
  await expect(call, "сразу, до ответа сервера").toHaveCount(0);
  await expect.poll(() => last(server)).toMatchObject({ t: "decline" });
  server.release();
  await expect.poll(() => server.challenges).toHaveLength(0);
  if (await page.getByRole("dialog").isVisible()) await page.keyboard.press("Escape");

  server.invite(server.friends[0]);
  server.mute = true;
  await expect(call).toBeVisible();
  await callReady(incomingCall(page));
  await call.getByRole("button", { name: "Принять" }).click();
  await expect(page).toHaveURL(/\/friends\/$/);
  await expect(page.getByRole("status").filter({ hasText: "Начинаем партию" })).toBeVisible();
  server.release();
  await expect.poll(() => last(server)).toMatchObject({ t: "accept" });
  await expect(page.getByText("Начинаем партию")).toHaveCount(0);
});

test("плашка не закрывает доску ни на одном телефоне, тихая сама уходит, вызов без хозяина не всплывает", async ({ page, isMobile }) => {
  test.skip(!isMobile, "На компьютере плашка стоит сбоку от доски");
  await page.clock.install();
  const server = await open(page, withFriends, "");
  await newGame(page);
  await myTurn(page);
  const board = page.getByTestId("board");
  server.invite({ ...person("Бабушка_Лида1945", 1240) }, { color: "b", time: { base: 900, inc: 10 } });
  const call = notice(page, "Вызов");
  await page.clock.runFor(500);
  await expect(call, "Бабушки нет в сети: партия всё равно не начнётся").toHaveCount(0);
  server.update(() => { server.friends[3].online = true; });
  await expect(call).toBeVisible();
  await callReady(incomingCall(page));
  for (const size of SIZES.iphone) {
    await page.setViewportSize(size);
    const [notice, place] = [(await call.boundingBox())!, (await board.boundingBox())!];
    expect(notice.y + notice.height, `${size.width}×${size.height}`).toBeLessThanOrEqual(place.y + 1);
    expect(notice.x).toBeGreaterThanOrEqual(0);
    expect(notice.x + notice.width).toBeLessThanOrEqual(size.width);
    for (const button of await call.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThan(43.5);
  }
  await page.clock.runFor(27_000);
  await expect(call, "постояла и ушла").toHaveCount(0);
  await expect(page.locator("#menu-button"), "след остался").toHaveAccessibleName(/ждут ответа: 1/);

  server.update(() => { server.requests = [person("ferzi")]; });
  const request = notice(page, "Приглашение в друзья");
  await expect(request).toContainText("ferzi");
  await page.clock.runFor(400);
  await request.getByRole("button", { name: "Принять" }).click();
  await expect(request).toHaveCount(0);
  await expect.poll(() => server.friends.map(({ name }) => name)).toContain("ferzi");
});

test("партия началась, а ты на другой странице: сайт сам ведёт к доске, но обратно не тянет", async ({ page }) => {
  const server = await open(page, withFriends, "lessons/");
  await expect(page.getByRole("heading", { name: "Уроки" })).toBeVisible();
  server.begin(server.friends[0]);
  await expect(page).toHaveURL(/\/friends\/$/);
  await go(page, "Дебюты");
  await expect(page).toHaveURL(/\/openings\/$/);
  const back = notice(page, "Идёт партия");
  await expect(back).toContainText("KnightRun");
  server.update(() => { server.friends[1].playing = false; });
  await expect(page, "сам ушёл — не возвращаем").toHaveURL(/\/openings\/$/);
  // Чужой вызов посреди партии с другом не отвлекает.
  server.invite(server.friends[1]);
  await expect(notice(page, "Вызов")).toHaveCount(0);
  await settled(page);
  await back.getByRole("button", { name: "К доске" }).click();
  await expect(page).toHaveURL(/\/friends\/$/);
  await expect(back).toHaveCount(0);
});

test("страница с доской ещё загружается: плашка говорит, что доска открывается", async ({ page }) => {
  let go = () => undefined as void;
  const held = new Promise<void>((resolve) => { go = resolve; });
  await page.route(/\/friends\/.*\.txt/, async (route) => { await held; await route.continue(); });
  const server = await open(page, withFriends, "lessons/");
  server.invite(server.friends[0]);
  const call = notice(page, "Вызов");
  await expect(call).toBeVisible();
  await callReady(incomingCall(page));
  await call.getByRole("button", { name: "Принять" }).click();
  await expect(notice(page, "Партия начинается")).toContainText("Открываем доску");
  await expect(notice(page, "Идёт партия"), "с доски ещё никто не уходил").toHaveCount(0);
  go();
  await expect(page).toHaveURL(/\/friends\/$/);
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(notice(page, "Партия начинается")).toHaveCount(0);
});

test("обрыв связи: друзья на месте, спокойная строка, действие ждёт связи или честно отказывает", async ({ page }) => {
  const server = await open(page, withFriends);
  await expect(card(page, "KnightRun")).toContainText("В сети");
  await settled(page);
  const place = await card(page, "KnightRun").boundingBox();
  server.cut();
  await expect(page.getByRole("status").filter({ hasText: "Нет связи" })).toBeVisible();
  expect(await card(page, "KnightRun").boundingBox(), "страница не сдвинулась").toEqual(place);

  await card(page, "KnightRun").getByRole("button", { name: /Вызвать/ }).click();
  await sheet(page).getByRole("button", { name: "Играть!" }).click();
  await expect(sheet(page).getByRole("status")).toHaveText(/Ждём ответа/);
  await expect(sheet(page).getByRole("status")).toHaveText(/Нет связи с сервером/, { timeout: 8000 });

  // Связь вернулась, пока действие ждало.
  await sheet(page).getByRole("button", { name: "Вызвать снова" }).click();
  server.down = false;
  await expect.poll(() => last(server), { timeout: 15_000 }).toMatchObject({ t: "challenge" });
  await expect(sheet(page).getByRole("status")).toHaveText(/Ждём ответа/);
  await sheet(page).getByRole("button", { name: "Закрыть" }).click();
  await expect(page.getByText("Нет связи")).toHaveCount(0);
});

test("сервер забыл устройство или сайт устарел: об этом сказано", async ({ page }) => {
  const server = await open(page, withFriends);
  await page.evaluate(() => localStorage.setItem("friends-token", "old"));
  await page.reload();
  await expect(page.getByLabel("Ник", { exact: true })).toBeVisible();
  await expect(page.getByText("Это устройство больше не подключено")).toBeVisible();
  await expect(card(page, "KnightRun")).toHaveCount(0);
  expect(server.visits).toBeGreaterThan(1);
});

test("без ника другие страницы не подключаются, а код друзей не задерживает их открытие", async ({ page, context }) => {
  const server = await new FriendsServer().start(page, false);
  await page.goto("./games/");
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  // Файлы, без которых страница не откроется. Остальное меню загружает потом, как и другие разделы.
  const first = await page.evaluate(async () => {
    const html = await (await fetch(location.href)).text();
    const files = [...new Set([...html.matchAll(/src="([^"]+\.js)"/g)].map(([, file]) => file))];
    return Promise.all(files.map(async (file) => (await fetch(file)).text()));
  });
  expect(first.length).toBeGreaterThan(3);
  expect(first.filter((code) => /теперь у тебя в друзьях|Приглашение в друзья/.test(code))).toHaveLength(0);
  await page.waitForTimeout(1500);
  expect(server.visits).toBe(0);

  const other = await context.newPage();
  const second = await new FriendsServer().start(other);
  await other.goto("./games/");
  await expect.poll(() => second.visits).toBe(1);
});

test("код друзей не загрузился: остальной сайт работает, а друзья появляются со следующей попытки", async ({ page }) => {
  const server = await new FriendsServer().start(page);
  let broken = true;
  await page.route(/\.js$/, async (route) => {
    const reply = await route.fetch();
    return broken && (await reply.text()).includes("Приглашение в друзья") ? route.abort() : route.fulfill({ response: reply });
  });
  await page.goto("./games/");
  await page.waitForTimeout(2500);
  await expect(page.getByRole("heading", { name: "Партии" })).toBeVisible();
  expect(server.visits).toBe(0);
  broken = false;
  await expect.poll(() => server.visits, { timeout: 20_000 }).toBe(1);
});

test("сайт открыли заново, а партия с другом идёт: сразу к доске", async ({ page }) => {
  const server = new FriendsServer();
  withFriends(server);
  server.begin(server.friends[0]);
  await server.start(page);
  await page.goto("./settings/");
  await expect(page).toHaveURL(/\/friends\/$/);
});

test("раскладка: всё помещается и нажимается на каждом экране", async ({ page }, info) => {
  test.setTimeout(120_000);
  const server = await open(page, withFriends);
  for (const size of sizesOf(info.project.name)) {
    const at = `${size.width}×${size.height}`;
    await page.setViewportSize(size);
    await expectTidy(page, `${at}: список`);
    server.update(() => {
      server.requests = [person("Константин_Х1234", 1530)];
      server.sent = [person("Александр-Великий", 0)];
    });
    server.invite(server.friends[3], { time: { base: 5400, inc: 30 } });
    await expect(page.getByRole("region", { name: "Ждут твоего ответа" })).toBeVisible();
    await expectTidy(page, `${at}: ждут ответа`);

    await page.getByRole("button", { name: "Посмотреть всё" }).click();
    await page.getByRole("button", { name: "Ещё: Бабушка_Лида1945" }).click();
    await card(page, "Бабушка_Лида1945").getByRole("button", { name: "Убрать из друзей" }).click();
    await expectTidy(page, `${at}: полный список`);
    await page.getByRole("button", { name: "Назад" }).click();

    await page.locator("#my-nick").click();
    await page.getByRole("button", { name: "Показать код" }).click();
    await expect(page.getByText("K7M2 QXPT")).toBeVisible();
    await expectTidy(page, `${at}: свой ник`);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await card(page, "KnightRun").getByRole("button", { name: /Вызвать/ }).click();
    await expectTidy(page, `${at}: вызов`);
    const visible = async (what: Locator) => {
      const box = (await what.boundingBox())!;
      expect(box.y >= 0 && box.y + box.height <= size.height, `${at}: «${await what.innerText()}» на виду`).toBe(true);
    };
    const play = sheet(page).getByRole("button", { name: "Играть!" });
    await page.waitForTimeout(450);
    await visible(play);
    // Весь вызов целиком без прокрутки входит на обычный телефон.
    if (size.height >= 667) await visible(sheet(page).getByTitle("Чёрными"));
    await sheet(page).getByRole("button", { name: "На выбор" }).click();
    await sheet(page).getByRole("button", { name: "Сменить" }).click();
    await expectTidy(page, `${at}: вызов раскрыт`);
    await visible(play);
    await play.click();
    await expect(sheet(page).getByRole("status")).toHaveText(/Ждём ответа/);
    await expectTidy(page, `${at}: ждём`);
    await sheet(page).getByRole("button", { name: "Отменить вызов" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    server.update(() => { server.requests = []; server.sent = []; server.challenges = []; });
  }

  // Без друзей и без ника.
  server.update(() => { server.friends = []; });
  await expect(page.getByRole("region", { name: "Друзей пока нет" })).toBeVisible();
  for (const size of sizesOf(info.project.name)) {
    await page.setViewportSize(size);
    await expectTidy(page, `${size.width}: пусто`);
  }
  await page.evaluate(() => localStorage.clear());
  server.down = true;
  await page.reload();
  await expect(page.getByLabel("Ник", { exact: true })).toBeVisible();
  for (const size of sizesOf(info.project.name)) {
    await page.setViewportSize(size);
    await expectTidy(page, `${size.width}: первый вход`);
    const more = (await page.getByRole("button", { name: "Уже есть ник на другом устройстве" }).boundingBox())!;
    expect(more.y + more.height, `${size.height}: всё видно без прокрутки`).toBeLessThanOrEqual(size.height);
  }
});

test("меню: восемь разделов на восьми клетках, все на экране", async ({ page, isMobile }, info) => {
  await open(page, (server) => { withFriends(server); server.requests = [person("ferzi"), person("ёжик")]; });
  for (const size of sizesOf(info.project.name)) {
    await page.setViewportSize(size);
    if (isMobile) await page.locator("#menu-button").click();
    const links = page.getByRole("navigation", { name: "Разделы" }).filter({ visible: true }).getByRole("link");
    await expect(links).toHaveCount(8);
    await expect(links.nth(2)).toHaveAccessibleName(/Друзья/);
    await expect(links.nth(2)).toHaveAttribute("aria-current", "page");
    await page.waitForTimeout(700);
    const cells = await links.evaluateAll((all) => all.map((link) => {
      const cell = link.firstElementChild!;
      const { top, bottom, width, height } = cell.getBoundingClientRect();
      return { top, bottom, width, height, y: getComputedStyle(cell).backgroundPositionY };
    }));
    for (const [i, cell] of cells.entries()) {
      expect(cell.height, `${size.height}`).toBeGreaterThanOrEqual(52);
      expect(cell.height).toBe(cell.width);
      if (i) expect(Math.abs(cell.top - cells[i - 1].bottom), "клетки стоят вплотную").toBeLessThan(0.1);
      expect(parseFloat(cell.y), "клетки идут по вертикали доски").toBeCloseTo((i * 100) / 7, 1);
    }
    expect(cells.at(-1)!.bottom).toBeLessThanOrEqual(size.height);
    if (isMobile) await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("нет ошибок в консоли", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await open(page, (server) => { withFriends(server); server.friends[4].seen = Date.now() - 40 * 24 * HOUR; });
  await expect(card(page, "ёжик")).toContainText("Давно не в сети");
  await page.reload();
  await expect(card(page, "KnightRun")).toBeVisible();
  await go(page, "Уроки");
  await go(page, "Друзья");
  await expect(card(page, "KnightRun")).toBeVisible();
  expect(problems).toEqual([]);
});
