import { afterAll, beforeAll, expect, it } from "vitest";
import { PROTOCOL, TOO_MANY_DEVICES } from "@/lib/friends/protocol";
import { befriend, begin, Device, play, startServer } from "./friendsServerHelp";

/** Игра с друзьями на настоящем сервере. Сроки сокращены, остальное как у игроков. */
let server: Awaited<ReturnType<typeof startServer>>;
let url = "";
const AGREED_MS = 2500;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
beforeAll(async () => {
  server = await startServer({ FIRST_MOVE_MS: 2500, CLAIM_AFTER_MS: 1500, SILENT_MS: 2500, HELLO_MS: 1500, MIN_BASE: 1, HERE_MS: 1500, AGREED_MS, DOUBT_MS: 300, PAUSE_MS: 4000 });
  url = server.url;
}, 90_000);
afterAll(() => server?.stop());

const MATE = "f2f3 e7e5 g2g4 d8h4";
const STALEMATE = "e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6";
const KNIGHTS = "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8";
/** У чёрных остаётся один король, ходят белые. */
const BARE_KING = "d2d3 h7h6 c1h6 g7g5 h6g5 f7f6 g5f6 h8h3 g1h3 e7e5 f6d8 g8f6 d8f6 f8a3 f6e5 a3d6 e5d6 c7c5 d6b8 d7d6 b8d6 a8b8 d6b8 c5c4 d3c4 b7b5 c4b5 a7a6 b5a6 c8b7 a6b7 e8f7";
let count = 0;
/** Два новых друга на связи. */
async function pair(): Promise<[Device, Device]> {
  const number = ++count;
  const [a, b] = [await Device.register(url, `Белый-${number}`), await Device.register(url, `Чёрный-${number}`)];
  await befriend(a, b);
  return [a, b];
}
const time = { base: 600, inc: 0 };

it("ник: занятый, похожий и неправильный не проходят, а свой открывается снова", async () => {
  const anna = await Device.register(url, "  Семён ");
  expect(anna.welcome.me).toEqual({ id: anna.me, name: "Семён", rating: 800, games: 0 });
  expect(anna.token.length).toBeGreaterThan(40);
  const guest = await Device.open(url);
  expect(await guest.ask({ t: "register", v: PROTOCOL, name: "СЕМЕН" })).toMatchObject({ t: "error", code: "name-taken", text: "Такой ник уже занят" });
  expect(await guest.refused({ t: "register", v: PROTOCOL, name: "ab" })).toBe("name-bad");
  expect(await guest.refused({ t: "register", v: PROTOCOL + 1, name: "Новый" })).toBe("version");
  expect(await guest.refused({ t: "hello", v: PROTOCOL, token: "нет такого" })).toBe("token");
  // После отказа можно попробовать снова в том же соединении.
  await guest.ok({ t: "register", v: PROTOCOL, name: "Марк" });
  expect((await anna.again(url)).welcome).toMatchObject({ me: { id: anna.me }, game: null });

  await anna.ok({ t: "rename", name: "семЕн" });
  await anna.sees(({ me }) => me.name === "семЕн");
  expect(await anna.refused({ t: "rename", name: "марк" })).toBe("name-taken");
});

it("дружба: приглашение, отказ, встречное приглашение, кто на связи", async () => {
  const [a, b] = [await Device.register(url, "Дружба-1"), await Device.register(url, "Дружба-2")];
  expect(await a.refused({ t: "add", name: "Никто-Такой" })).toBe("nobody");
  expect(await a.refused({ t: "add", name: "дружба-1" })).toBe("self");
  await a.ok({ t: "add", name: "дружба-2" });
  expect(a.lobby.sent).toEqual([{ id: b.me, name: "Дружба-2", rating: 800 }]);
  expect(await a.refused({ t: "add", name: "Дружба-2" })).toBe("already");
  await b.sees(({ requests }) => requests[0]?.id === a.me);
  await b.ok({ t: "answer", person: a.me, yes: false });
  await a.sees(({ sent }) => !sent.length);
  expect(await b.refused({ t: "answer", person: a.me, yes: true })).toBe("gone");
  // Не друга вызвать нельзя.
  expect(await a.refused({ t: "challenge", to: b.me, time, color: "random", rated: true })).toBe("nobody");

  await a.ok({ t: "add", name: "Дружба-2" });
  await b.ok({ t: "add", name: "Дружба-1" });
  const { friends, sent } = await a.sees((lobby) => lobby.friends.length === 1);
  expect(sent).toEqual([]);
  expect(friends[0]).toMatchObject({ id: b.me, online: true, playing: false, score: { won: 0, lost: 0, drawn: 0 } });
  expect(await a.refused({ t: "add", name: "Дружба-2" })).toBe("already");

  await b.leave();
  await a.sees((lobby) => !lobby.friends[0].online);
  const back = await b.again(url);
  await a.sees((lobby) => lobby.friends[0].online);
  await a.ok({ t: "remove", person: b.me });
  await back.sees((lobby) => !lobby.friends.length);
});

it("вызов: один на друга, принять может только он, партия с другим снимает остальные", async () => {
  const [a, b] = await pair();
  const c = await Device.register(url, "Третий");
  await befriend(b, c);
  await befriend(a, c);
  expect(await a.refused({ t: "challenge", to: b.me, time: { base: 0, inc: 0 }, color: "w", rated: true })).toBe("bad");
  await a.ok({ t: "challenge", to: b.me, time, color: "w", rated: true });
  // Новый вызов тому же другу заменяет прежний.
  await a.ok({ t: "challenge", to: b.me, time: { base: 180, inc: 2 }, color: "b", rated: false });
  const { challenges: [one, ...rest] } = await b.sees(({ challenges }) => challenges[0]?.time.base === 180);
  expect(rest).toEqual([]);
  expect(one).toMatchObject({ from: { id: a.me }, to: { id: b.me }, time: { base: 180, inc: 2 }, color: "b", rated: false, rematchOf: null });
  // Свой вызов принять нельзя, чужой — не увидеть.
  expect(await a.refused({ t: "accept", challenge: one.id })).toBe("gone");
  expect(await c.refused({ t: "accept", challenge: one.id })).toBe("gone");
  expect(await c.refused({ t: "decline", challenge: one.id })).toBe("gone");

  await a.leave();
  const back = await a.again(url);
  await b.ok({ t: "decline", challenge: one.id });
  expect(await back.next("declined")).toMatchObject({ challenge: one.id, by: { id: b.me } });
  await back.sees(({ challenges }) => !challenges.length);

  // Партия с третьим снимает остальные вызовы обоих и показывает друзьям, что они играют.
  await back.ok({ t: "challenge", to: b.me, time, color: "random", rated: true });
  await c.ok({ t: "challenge", to: b.me, time, color: "random", rated: true });
  await begin(c, back);
  await b.sees(({ challenges, friends }) => !challenges.length && friends.every(({ playing }) => playing));
  expect(await c.refused({ t: "challenge", to: b.me, time, color: "random", rated: true })).toBe("busy");
  await b.ok({ t: "challenge", to: back.me, time, color: "random", rated: true });
  const { challenges } = await back.sees((lobby) => lobby.challenges.length === 1);
  expect(await back.refused({ t: "accept", challenge: challenges[0].id })).toBe("busy");
});

it("вызвавший ушёл с сайта: вызов виден и принимается, а партия начинается сама, когда он вернётся", async () => {
  const [a, b] = await pair();
  await a.ok({ t: "challenge", to: b.me, time, color: "w", rated: true });
  await a.leave();
  const { challenges: [call] } = await b.sees(({ friends }) => !friends[0].online);
  expect(call).toMatchObject({ from: { id: a.me }, accepted: false });
  await b.ok({ t: "accept", challenge: call.id });
  await b.sees(({ challenges }) => challenges[0]?.accepted === true);
  expect(b.has("game"), "без соперника партия не начинается").toBe(false);

  const back = await a.again(url);
  const [mine, theirs] = [await back.next("game"), await b.next("game")];
  expect(mine.game).toMatchObject({ id: theirs.game.id, white: { id: a.me }, black: { id: b.me }, moves: [], over: null });
  for (const one of [back, b]) await one.sees(({ challenges, friends }) => !challenges.length && friends[0].playing);
});

it("вызвавший только что свернул сайт и ещё числится в сети: партия дожидается его, а не отменяется", async () => {
  const [a, b] = await pair();
  await a.ok({ t: "challenge", to: b.me, time, color: "w", rated: true });
  a.vanish();
  await wait(1700);
  const { challenges: [call], friends } = await b.sees(({ challenges }) => challenges.length === 1);
  expect(friends[0].online).toBe(true);
  await b.ok({ t: "accept", challenge: call.id });
  await b.sees(({ challenges }) => challenges[0]?.accepted === true);
  expect(b.has("game")).toBe(false);
  const back = await a.again(url);
  await Promise.all([back.next("game"), b.next("game")]);
});

it("принятый вызов: ушли оба, начинается со вторым; можно передумать; давнее согласие не считается", async () => {
  const [a, b] = await pair();
  const leaveAndAccept = async (from: Device, to: Device) => {
    await from.ok({ t: "challenge", to: to.me, time, color: "random", rated: false });
    await from.leave();
    const { challenges: [call] } = await to.sees(({ friends, challenges }) => !friends[0].online && challenges.length === 1);
    await to.ok({ t: "accept", challenge: call.id });
    return call.id;
  };
  // Передумал.
  const first = await leaveAndAccept(a, b);
  await b.ok({ t: "decline", challenge: first });
  let back = await a.again(url);
  expect(back.welcome).toMatchObject({ game: null, challenges: [] });

  // Согласие старше AGREED_MS: партия не застаёт врасплох, вызов снова ждёт ответа.
  const second = await leaveAndAccept(back, b);
  await wait(AGREED_MS + 200);
  back = await back.again(url);
  await b.sees(({ friends, challenges }) => friends[0].online && challenges[0]?.accepted === false);
  expect(back.has("game")).toBe(false);
  await back.ok({ t: "decline", challenge: second });

  // Ушли оба: первый вернувшийся видит, что вызов принят, со вторым партия начинается.
  await leaveAndAccept(back, b);
  await b.leave();
  back = await back.again(url);
  expect(back.welcome).toMatchObject({ game: null, challenges: [{ accepted: true }] });
  await b.again(url);
  await back.next("game");
});

it("партия до мата: ходы, часы, рейтинг, счёт и архив", async () => {
  const [a, b] = await pair();
  const game = await begin(a, b, { time: { base: 300, inc: 3 } });
  expect(game).toMatchObject({
    white: { id: a.me, rating: 800 }, black: { id: b.me, rating: 800 }, moves: [], rated: true, draw: null, over: null,
    clocks: { w: 300_000, b: 300_000, running: null }, away: { w: null, b: null },
  });
  expect(game.firstMove).toBeGreaterThan(2000);

  // Чужая очередь, чужой номер хода, невозможный ход: отказ и партия целиком.
  for (const [device, ply, uci] of [[b, 0, "e7e5"], [a, 1, "e2e4"], [a, 0, "e2e5"], [a, 0, "e2e4q"]] as const) {
    expect(await device.refused({ t: "move", game: game.id, ply, uci, spent: 0 })).toBe("illegal");
    expect((await device.next("game")).game).toMatchObject({ id: game.id, moves: [] });
  }

  await a.ok({ t: "move", game: game.id, ply: 0, uci: "f2f3", spent: 0 });
  expect(await b.next("moved")).toMatchObject({ ply: 0, uci: "f2f3", clocks: { w: 300_000, b: 300_000, running: null } });
  // Повтор принятого хода — не ошибка, второй раз его никто не увидит.
  await a.ok({ t: "move", game: game.id, ply: 0, uci: "f2f3", spent: 0 });
  await b.ok({ t: "move", game: game.id, ply: 1, uci: "e7e5", spent: 0 });
  expect(b.has("game")).toBe(false);
  expect(await a.next("moved", ({ ply }) => ply === 1)).toMatchObject({ firstMove: null, clocks: { w: 300_000, running: "w" } });
  // Предход: часы не тратятся, прибавка есть.
  await a.ok({ t: "move", game: game.id, ply: 2, uci: "g2g4", spent: 0 });
  expect(await b.next("moved", ({ ply }) => ply === 2)).toMatchObject({ clocks: { w: 303_000, running: "b" } });
  await b.ok({ t: "move", game: game.id, ply: 3, uci: "d8h4", spent: 0 });

  const { over, clocks } = await a.next("over");
  expect(over).toMatchObject({ winner: "b", reason: "mate", ratings: { w: { before: 800, after: 780 }, b: { before: 800, after: 820 } } });
  expect(clocks.running).toBe(null);
  await b.next("over");
  const { me, friends } = await b.sees((lobby) => lobby.me.games === 1);
  expect(me.rating).toBe(820);
  expect(friends[0]).toMatchObject({ rating: 780, playing: false, score: { won: 1, lost: 0, drawn: 0 } });
  expect(await a.refused({ t: "resign", game: game.id })).toBe("gone");
  // Последний ход мог потерять ответ: повтор и после конца партии не ошибка.
  await b.ok({ t: "move", game: game.id, ply: 3, uci: "d8h4", spent: 0 });

  await a.ok({ t: "archive", after: 0 });
  const { games } = await a.next("archive");
  expect(games).toHaveLength(1);
  expect(games[0]).toMatchObject({ id: game.id, white: { rating: 800 }, moves: MATE.split(" "), over: { winner: "b", reason: "mate" }, firstMove: null });
  await a.ok({ t: "archive", after: games[0].over!.at });
  expect((await a.next("archive")).games).toEqual([]);
});

it("чужая партия недоступна", async () => {
  const [a, b] = await pair();
  const stranger = await Device.register(url, "Чужой");
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  expect(await stranger.refused({ t: "move", game: id, ply: 2, uci: "g1f3", spent: 0 })).toBe("gone");
  for (const t of ["resign", "claim", "rematch"] as const) expect(await stranger.refused({ t, game: id })).toBe("gone");
  expect(await stranger.refused({ t: "draw", game: id, yes: true })).toBe("gone");
  expect(stranger.has("game")).toBe(false);
  await a.ok({ t: "resign", game: id });
  expect((await b.next("over")).over).toMatchObject({ winner: "b", reason: "resign" });
  await stranger.ok({ t: "archive", after: 0 });
  expect((await stranger.next("archive")).games).toEqual([]);
});

it("ничья: предложение, отказ ходом, одно на ход, согласие", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  expect(await a.refused({ t: "draw", game: id, yes: true })).toBe("bad");
  await play(id, a, b, "e2e4 e7e5");
  await a.ok({ t: "draw", game: id, yes: true });
  expect((await b.next("draw")).draw).toBe("w");
  // Свой ход предложение не снимает, ход соперника — снимает.
  await play(id, a, b, "g1f3", 2);
  expect(b.has("draw")).toBe(false);
  await play(id, a, b, "b8c6", 3);
  expect((await b.next("draw")).draw).toBe(null);
  await a.ok({ t: "draw", game: id, yes: true });
  await b.ok({ t: "draw", game: id, yes: false });
  await a.next("draw", ({ draw }) => draw === null);
  await a.next("draw", ({ draw }) => draw === null);
  expect(await a.refused({ t: "draw", game: id, yes: true })).toBe("limit");
  await b.ok({ t: "draw", game: id, yes: true });
  await a.ok({ t: "draw", game: id, yes: true });
  expect((await b.next("over")).over).toMatchObject({ winner: null, reason: "agreed", ratings: { w: { after: 800 }, b: { after: 800 } } });
  await a.sees(({ friends }) => friends[0].score.drawn === 1);
});

it("ничья сама: пат и троекратное повторение; без рейтинга он не меняется", async () => {
  const [a, b] = await pair();
  const first = await begin(a, b, { rated: false });
  await play(first.id, a, b, STALEMATE);
  expect((await b.next("over")).over).toMatchObject({ winner: null, reason: "stalemate", ratings: null });
  const second = await begin(b, a, { rated: false });
  await play(second.id, b, a, KNIGHTS);
  expect((await b.next("over")).over).toMatchObject({ winner: null, reason: "repetition" });
  await a.sees(({ me, friends }) => me.games === 0 && friends[0].score.drawn === 2);
});

it("реванш: встречный сразу начинает партию с обменом цветов", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b, { time: { base: 180, inc: 2 }, rated: false });
  expect(await a.refused({ t: "rematch", game: id })).toBe("busy");
  await play(id, a, b, MATE);
  await a.next("over");
  await a.ok({ t: "rematch", game: id });
  await a.ok({ t: "rematch", game: id });
  const { challenges } = await b.sees((lobby) => lobby.challenges.length === 1);
  expect(challenges[0]).toMatchObject({ rematchOf: id, color: "b", time: { base: 180, inc: 2 }, rated: false });
  await b.ok({ t: "rematch", game: id });
  const { game } = await a.next("game");
  expect(game).toMatchObject({ white: { id: b.me }, black: { id: a.me }, time: { base: 180, inc: 2 }, rated: false, moves: [] });
  await a.sees((lobby) => !lobby.challenges.length);
});

it("первый ход не сделан: партия отменяется и нигде не остаётся", async () => {
  const [a, b] = await pair();
  const first = await begin(a, b);
  expect((await a.next("over")).over).toMatchObject({ winner: null, reason: "aborted", ratings: null });
  expect((await b.next("over")).game).toBe(first.id);
  // У чёрных на первый ход своя минута. Сдача до первых ходов — тоже отмена.
  const second = await begin(a, b);
  await a.ok({ t: "move", game: second.id, ply: 0, uci: "e2e4", spent: 0 });
  expect((await b.next("moved")).firstMove).toBeGreaterThan(2000);
  await b.ok({ t: "resign", game: second.id });
  expect((await a.next("over")).over.reason).toBe("aborted");
  await a.ok({ t: "archive", after: 0 });
  expect((await a.next("archive")).games).toEqual([]);
  expect(a.lobby).toMatchObject({ me: { games: 0 }, friends: [{ playing: false, score: { won: 0, lost: 0, drawn: 0 } }] });
});

it("флажок: сервер сам заканчивает партию по времени", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b, { time: { base: 1, inc: 0 } });
  await play(id, a, b, "e2e4 e7e5 g1f3");
  const { over, clocks } = await a.next("over");
  expect(over).toMatchObject({ winner: "w", reason: "time" });
  expect(clocks).toMatchObject({ b: 0, running: null });
  expect(await b.refused({ t: "move", game: id, ply: 3, uci: "b8c6", spent: 100 })).toBe("illegal");
  expect((await b.next("game")).game.over).toMatchObject({ winner: "w", reason: "time" });
});

it("честные часы: задержка сети не в счёт, а думать дольше своего времени нельзя", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b, { time: { base: 1, inc: 0 } });
  await play(id, a, b, "e2e4 e7e5");
  await new Promise((resolve) => setTimeout(resolve, 600));
  // По своим часам игрок думал 100 мс, остальное — дорога.
  await a.ok({ t: "move", game: id, ply: 2, uci: "g1f3", spent: 100 });
  const { clocks } = await b.next("moved", ({ ply }) => ply === 2);
  expect(clocks.w).toBe(900);
  // Больше прошедшего не спишется, даже если сайт насчитал лишнее.
  await b.ok({ t: "move", game: id, ply: 3, uci: "b8c6", spent: 10_000 });
  expect((await a.next("moved", ({ ply }) => ply === 3)).clocks.b).toBeGreaterThan(500);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(await a.ask({ t: "move", game: id, ply: 4, uci: "f1c4", spent: 1100 })).toMatchObject({ code: "illegal", text: "Время вышло" });
  expect((await a.next("over")).over).toMatchObject({ winner: "b", reason: "time" });
});

it("время вышло, но у соперника один король: ничья", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b, { time: { base: 2, inc: 0 } });
  await play(id, a, b, BARE_KING);
  expect((await b.next("over")).over).toMatchObject({ winner: null, reason: "time-material" });
});

it("нет связи — часы стоят: соперник это видит, а вернувшийся ходит с тем же временем", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  await a.leave();
  const gone = await b.next("away");
  expect(gone.away.w).toBeLessThan(1000);
  expect(gone.clocks).toMatchObject({ running: null });
  await wait(1200);
  const back = await a.again(url);
  expect(back.welcome.game!.clocks).toEqual({ w: gone.clocks!.w, b: 600_000, running: "w" });
  expect((await b.next("away")).clocks).toEqual(back.welcome.game!.clocks);
  // Соперник ходит, пока друга нет: его часы не начинаются.
  await back.ok({ t: "move", game: id, ply: 2, uci: "g1f3", spent: 0 });
  await back.leave();
  await b.ok({ t: "move", game: id, ply: 3, uci: "b8c6", spent: 0 });
  const { clocks } = await b.next("moved", ({ ply }) => ply === 3);
  expect(clocks.running).toBe(null);
  await wait(1200);
  // Ход он не видел. А если видел, часы шли, пока он сам не потерял связь.
  const late = await a.again(url, { gap: { game: id, ply: 3, ms: 100 } });
  expect(late.welcome.game!.clocks).toMatchObject({ w: clocks.w, running: "w" });
  await late.leave();
  await wait(1200);
  const { w } = (await a.again(url, { gap: { game: id, ply: 4, ms: 500 } })).welcome.game!.clocks;
  expect(w).toBeLessThan(clocks.w - 600);
  expect(w).toBeGreaterThan(clocks.w - 1100);
});

it("соединение замерло, а сервер этого не заметил: сайт говорит, сколько был без связи, и время возвращается", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  await wait(600);
  a.vanish();
  await wait(1200);
  // Больше, чем сервер его не слышал, не вернётся.
  const greedy = await a.again(url, { gap: { game: id, ply: 2, ms: 600_000 } });
  const { clocks } = greedy.welcome.game!;
  expect(clocks.w).toBeLessThan(599_700);
  expect(clocks.w).toBeGreaterThan(598_900);
  expect((await b.next("away")).clocks!.w).toBe(clocks.w);

  // Хода друга он не видел: думать ещё не начинал.
  await greedy.ok({ t: "move", game: id, ply: 2, uci: "g1f3", spent: 0 });
  await b.ok({ t: "move", game: id, ply: 3, uci: "b8c6", spent: 0 });
  const { clocks: before } = await b.next("moved", ({ ply }) => ply === 3);
  await wait(900);
  const blind = await greedy.again(url, { gap: { game: id, ply: 3, ms: 0 } });
  expect(blind.welcome.game!.clocks).toMatchObject({ w: before.w, running: "w" });
  // Обычная смена соединения времени не возвращает.
  await wait(700);
  const usual = await blind.again(url, { gap: { game: id, ply: 4, ms: 0 } });
  expect(usual.welcome.game!.clocks.w).toBeLessThan(before.w - 600);
});

it("время вышло, а игрока не слышно: сервер ждёт, и вернувшийся продолжает партию", async () => {
  const [a, b] = await pair();
  const shown = await a.again(url, { shown: true });
  await a.leave();
  const { id } = await begin(shown, b, { time: { base: 1, inc: 0 } });
  await play(id, shown, b, "e2e4 e7e5");
  shown.vanish();
  // Своя секунда и секунда на задержку сети прошли.
  await wait(2300);
  expect(b.has("over")).toBe(false);
  const back = await shown.again(url, { shown: true, gap: { game: id, ply: 2, ms: 1900 } });
  expect(back.welcome.game).toMatchObject({ over: null, clocks: { running: "w" } });
  expect(back.welcome.game!.clocks.w).toBeGreaterThan(300);
  await back.ok({ t: "move", game: id, ply: 2, uci: "g1f3", spent: 100 });
  // А кто на связи, тот проигрывает по времени как обычно.
  await b.ok({ t: "move", game: id, ply: 3, uci: "b8c6", spent: 0 });
  const { over } = await b.next("over", undefined, 3500);
  expect(over).toMatchObject({ winner: "b", reason: "time" });
});

it("пропал открытый на экране сайт: сервер замечает это быстрее, чем свёрнутый", async () => {
  const [a, b] = await pair();
  const shown = await a.again(url, { shown: true });
  await a.leave();
  const { id } = await begin(shown, b);
  await play(id, shown, b, "e2e4 e7e5");
  const at = Date.now();
  shown.vanish();
  await b.next("away", ({ away }) => away.w !== null);
  expect(Date.now() - at).toBeLessThan(2300);
  const back = await shown.again(url, { shown: true });
  await back.ok({ t: "shown", yes: false });
  await b.next("away", ({ away }) => away.w === null);
  back.vanish();
  await wait(1900);
  expect(b.has("away"), "свёрнутый отзывается редко").toBe(false);
  await b.next("away", ({ away }) => away.w !== null);
});

it("партию бросили оба: она кончается сама", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  await Promise.all([a.leave(), b.leave()]);
  await wait(4300);
  expect((await b.again(url)).welcome.game).toMatchObject({ id, over: { winner: "b", reason: "left" } });
});

it("обрыв и возвращение: соперник видит, партия продолжается с того же места", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  await b.leave();
  const { away } = await a.next("away");
  expect(away.w).toBe(null);
  expect(away.b).toBeLessThan(1000);
  expect(await a.refused({ t: "claim", game: id })).toBe("bad");
  const back = await b.again(url);
  expect((await a.next("away")).away).toEqual({ w: null, b: null });
  expect(back.welcome.game).toMatchObject({ id, moves: ["e2e4", "e7e5"], away: { w: null, b: null }, clocks: { running: "w" } });
  await play(id, a, back, "g1f3 b8c6", 2);
  // Второе соединение того же игрока: пока оно есть, игрок на месте.
  const second = await b.again(url);
  await back.leave();
  expect(await a.refused({ t: "claim", game: id })).toBe("bad");
  expect(a.has("away")).toBe(false);
  await play(id, a, second, "f1c4", 4);
});

it("телефон пропал молча: сервер это замечает, победу можно забрать, а итог виден по возвращении", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  await play(id, a, b, "e2e4 e7e5");
  b.vanish();
  // Время без связи считается с последней весточки, а не с проверки.
  expect((await a.next("away")).away.b).toBeGreaterThanOrEqual(2500);
  await a.sees(({ friends }) => !friends[0].online);
  await a.ok({ t: "claim", game: id });
  expect((await a.next("over")).over).toMatchObject({ winner: "w", reason: "left", ratings: { w: { after: 820 } } });
  const back = await b.again(url);
  expect(back.welcome.game).toMatchObject({ id, over: { winner: "w", reason: "left" } });
  // Второй раз её не показываем.
  await back.leave();
  expect((await b.again(url)).welcome.game).toBe(null);
});

it("второе устройство входит по одноразовому коду и видит всё то же", async () => {
  const [a, b] = await pair();
  const reply = await a.ask({ t: "link" });
  if (reply.t !== "code") throw new Error("нет кода");
  expect(reply.code).toMatch(/^[34679ACDEFGHJKMNPQRTWXY]{8}$/);
  expect(reply.until - Date.now()).toBeGreaterThan(9 * 60_000);
  const typed = `${reply.code.slice(0, 4)}-${reply.code.slice(4)}`.toLowerCase();
  const tablet = await Device.enter(url, { t: "login", v: PROTOCOL, code: typed });
  expect(tablet.me).toBe(a.me);
  expect(tablet.token).not.toBe(a.token);
  const guest = await Device.open(url);
  expect(await guest.refused({ t: "login", v: PROTOCOL, code: reply.code })).toBe("code-bad");

  const { id } = await begin(a, b);
  expect((await tablet.next("game")).game.id).toBe(id);
  await tablet.ok({ t: "move", game: id, ply: 0, uci: "e2e4", spent: 0 });
  for (const device of [a, b]) expect((await device.next("moved")).uci).toBe("e2e4");
  // Оба входа остаются рабочими.
  expect((await a.again(url)).me).toBe((await tablet.again(url)).me);
});

it("открыто больше десяти вкладок: уступает самая давняя и узнаёт почему, а соперник обрыва не видит", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b);
  const tabs = [a];
  for (let i = 0; i < 10; i++) tabs.push(await a.again(url));
  await a.until(() => tabs.some(({ closed }) => closed !== null), "вытеснение");
  expect(tabs.map(({ closed }) => closed).filter(Boolean)).toEqual([TOO_MANY_DEVICES]);
  await play(id, tabs.at(-1)!, b, "e2e4 e7e5");
  expect(b.has("away")).toBe(false);
});

it("безопасность: чужие сайты, мусор, молчуны и болтуны", async () => {
  for (const origin of [null, "https://evil.example", "https://zsasq1.github.io.evil.example", "http://localhost:3000.evil.example"]) {
    await expect(Device.open(url, origin)).rejects.toThrow("Сервер не пустил");
  }
  const site = await Device.open(url, "https://zsasq1.github.io");
  expect(await site.refused({ t: "archive", after: 0 })).toBe("bad");
  for (const text of ["", "привет", "null", "[]", '{"t":"hello"}', '{"t":"нет","id":1}', '{"t":"move","id":1,"game":{"$gt":""}}']) {
    site.raw(text);
    expect((await site.next("error")).code).toBe("bad");
  }
  site.raw("x".repeat(5000));
  await site.until(() => site.closed === 1009, "закрытие за размер");

  const silent = await Device.open(url);
  await silent.until(() => silent.closed === 4001, "закрытие без входа");

  const loud = await Device.register(url, "Болтун");
  for (let id = 100; id < 300; id++) loud.raw(JSON.stringify({ t: "archive", after: 0, id }));
  await loud.next("error", ({ code }) => code === "limit");
  await loud.until(() => loud.closed === 1008, "закрытие за частоту");
});

it("ход доходит до соперника сразу", async () => {
  const [a, b] = await pair();
  const { id } = await begin(a, b, { rated: false });
  const line = "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 d2d3 b7b5 a4b3 f8c5 c2c3 d7d6 b1d2 c8g4 h2h3 g4h5 d2f1 d8d7 f1g3 h5g6 f3h4 c5b6 a2a4 b5b4 c1g5 b4c3 b2c3 a6a5".split(" ");
  const delays: number[] = [];
  for (const [ply, uci] of line.entries()) {
    const [mover, rival] = ply % 2 ? [b, a] : [a, b];
    const sent = performance.now();
    const answer = mover.ok({ t: "move", game: id, ply, uci, spent: 0 });
    await rival.next("moved", (message) => message.ply === ply);
    delays.push(performance.now() - sent);
    await answer;
  }
  const middle = delays.sort((x, y) => x - y)[delays.length >> 1];
  console.info(`Ход от игрока до игрока: обычно ${middle.toFixed(1)} мс, самый долгий ${delays.at(-1)!.toFixed(1)} мс`);
  expect(middle).toBeLessThan(100);
});
