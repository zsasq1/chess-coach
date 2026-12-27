import { afterAll, beforeAll, expect, it } from "vitest";
import { PROTOCOL } from "@/lib/friends/protocol";
import { befriend, begin, Device, play, startServer } from "./friendsServerHelp";

/** Сервер падает и засыпает посреди партии, а ещё считает попытки: здесь ограничения настоящие, только меньше. */
let server: Awaited<ReturnType<typeof startServer>>;
let url = "";
const PLAYERS = 7;
beforeAll(async () => {
  server = await startServer({ LOG: 1, MIN_BASE: 1, HELLO_MS: 1000, CHALLENGE_MS: 5000, REGISTER_LIMIT: PLAYERS, LOGIN_LIMIT: 3 });
  url = server.url;
}, 90_000);
afterAll(() => server?.stop());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const awakenings = () => server.log().split("объект проснулся").length - 1;

it("сервер упал посреди партии: всё на месте, часы шли, игра продолжается", async () => {
  const [a, b, c, d] = [await Device.register(url, "Анна"), await Device.register(url, "Борис"), await Device.register(url, "Вера"), await Device.register(url, "Глеб")];
  await befriend(a, b);
  await befriend(c, d);
  const { id } = await begin(a, b, { time: { base: 60, inc: 0 } });
  const quick = await begin(c, d, { time: { base: 1, inc: 0 } });
  await play(quick.id, c, d, "e2e4 e7e5");
  await play(id, a, b, "f2f3 e7e5 g2g4");
  await a.ok({ t: "draw", game: id, yes: true });
  await server.restart(2500);
  await a.until(() => a.closed !== null && b.closed !== null, "обрыв");

  const [a2, b2] = [await a.again(url), await b.again(url)];
  expect(b2.welcome.friends[0]).toMatchObject({ id: a.me, online: true, playing: true });
  const { game } = b2.welcome;
  expect(game).toMatchObject({ id, moves: ["f2f3", "e7e5", "g2g4"], draw: "w", away: { w: null, b: null }, clocks: { running: "b" }, over: null });
  // Этот сайт не сказал, что был без связи: пока сервер лежал, время чёрных шло.
  expect(game!.clocks.b).toBeLessThan(57_500);
  expect(game!.clocks.b).toBeGreaterThan(30_000);
  // Сайт не знает, дошёл ли ход до обрыва, и шлёт его ещё раз.
  await a2.ok({ t: "move", game: id, ply: 2, uci: "g2g4", spent: 0 });
  await b2.ok({ t: "move", game: id, ply: 3, uci: "d8h4", spent: 0 });
  expect((await a2.next("over")).over).toMatchObject({ winner: "b", reason: "mate", ratings: { w: { before: 800, after: 780 } } });
  await b2.next("over");

  // У этой пары время вышло без сервера, но итог решается, только когда игрок вернётся: вдруг он скажет, что был без связи.
  const c2 = await c.again(url);
  expect(c2.welcome.game).toMatchObject({ id: quick.id, over: null, clocks: { w: 0 } });
  expect(await c2.next("over")).toMatchObject({ over: { winner: "b", reason: "time" }, clocks: { w: 0, running: null } });
  await Promise.all([a2, b2, c2].map((device) => device.leave()));
  await server.restart();
  const later = await a.again(url);
  expect(later.welcome).toMatchObject({ me: { rating: 780, games: 1 }, friends: [{ score: { won: 0, lost: 1, drawn: 0 } }], game: null });
  await later.ok({ t: "archive", after: 0 });
  expect((await later.next("archive")).games.map((one) => one.id)).toEqual([id]);
  await later.leave();
}, 120_000);

it("сервер засыпает посреди партии: связь держится, ping его не будит, ход доходит", async () => {
  const [a, b] = [await Device.register(url, "Дина"), await Device.register(url, "Егор")];
  await befriend(a, b);
  const { id } = await begin(a, b, { time: { base: 60, inc: 0 } });
  await play(id, a, b, "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1");
  const before = awakenings();
  await wait(13_000);
  expect(awakenings()).toBe(before);
  // Позиция повторилась трижды: сервер помнит всю партию, а не только доску.
  await b.ok({ t: "move", game: id, ply: 7, uci: "f6g8", spent: 13_000 });
  expect((await a.next("moved", ({ ply }) => ply === 7)).clocks.b).toBeLessThan(47_500);
  expect((await a.next("over")).over).toMatchObject({ winner: null, reason: "repetition" });
  // Запись в журнале появляется чуть позже ответа.
  await wait(500);
  expect(awakenings()).toBe(before + 1);
  expect(server.log()).toContain("объект проснулся, соединений: 2");
  expect(a.closed ?? b.closed).toBe(null);

  // Вызов живёт ограниченное время и пропадает сам.
  await a.ok({ t: "challenge", to: b.me, time: { base: 60, inc: 0 }, color: "w", rated: true });
  await b.sees(({ challenges }) => challenges.length === 1);
  await b.sees(({ challenges }) => !challenges.length);
}, 60_000);

it("нельзя без конца создавать ники и подбирать код", async () => {
  await Device.register(url, "Женя");
  const guest = await Device.open(url);
  expect(await guest.refused({ t: "register", v: PROTOCOL, name: "Зоя" })).toBe("limit");
  const reply = await (await Device.open(url)).ask({ t: "link" });
  expect(reply).toMatchObject({ t: "error", code: "bad" });
  for (let i = 0; i < 3; i++) expect(await guest.refused({ t: "login", v: PROTOCOL, code: `AAAAAAA${i}` })).toBe("code-bad");
  expect(await guest.refused({ t: "login", v: PROTOCOL, code: "AAAAAAAA" })).toBe("limit");
});
