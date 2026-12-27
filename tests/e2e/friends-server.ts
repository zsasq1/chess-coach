import type { Page, WebSocketRoute } from "@playwright/test";
import { nameKey, type Challenge, type ChallengeOptions, type ErrorCode, type Friend, type LiveGame, type Lobby, type Person, type Request, type ServerMessage } from "../../lib/friends/protocol";

const URL = "wss://friends.test/ws";
export const HOUR = 3_600_000;
export const CODE = "K7M2QXPT";
const TEN: ChallengeOptions = { time: { base: 600, inc: 0 }, color: "random", rated: true };

export const person = (name: string, rating = 800): Person => ({ id: `id-${nameKey(name)}`, name, rating });
export const friend = (name: string, more: Partial<Friend> = {}): Friend => ({
  ...person(name), online: false, playing: false, seen: Date.now() - 2 * HOUR, score: { won: 0, lost: 0, drawn: 0 }, ...more,
});

/** Подменный сервер друзей: отвечает по договору из lib/friends/protocol.ts и помнит, о чём его просили. */
export class FriendsServer {
  me = { ...person("Эдик", 812), games: 14 };
  friends: Friend[] = [];
  requests: Person[] = [];
  sent: Person[] = [];
  challenges: Challenge[] = [];
  game: LiveGame | null = null;
  /** Кого можно найти по нику. */
  people: Person[] = [];
  asked: Request[] = [];
  /** Сколько раз сайт подключался. */
  visits = 0;
  /** Сервер молчит: видно, что экран изменился без него. */
  mute = false;
  /** Чем ответить на следующую просьбу вместо обычного ответа. */
  refusal: [ErrorCode, string] | null = null;
  /** Сервера нет совсем. */
  down = false;
  private held: [WebSocketRoute, Request][] = [];
  /** Кто вошёл. Соединений бывает два: сайт меняет прежнее на новое без обрыва. */
  private routes = new Set<WebSocketRoute>();
  /** Чья просьба выполняется: ответ на неё получает только он. */
  private asker: WebSocketRoute | null = null;
  private count = 0;

  /** known — ник на этом устройстве уже выбран. */
  async start(page: Page, known = true): Promise<this> {
    await page.addInitScript(([url, token]) => {
      (window as { FRIENDS_URL?: string }).FRIENDS_URL = url;
      if (token && !sessionStorage.getItem("friends-test")) localStorage.setItem("friends-token", token);
      sessionStorage.setItem("friends-test", "1");
    }, [URL, known ? "secret" : ""] as const);
    await page.routeWebSocket(URL, (route) => {
      if (this.down) return void route.close();
      this.visits++;
      route.onClose(() => {
        this.routes.delete(route);
        void route.close();
      });
      route.onMessage((text) => {
        if (text === "ping") return this.down ? undefined : route.send("pong");
        const request = JSON.parse(String(text)) as Request;
        this.asked.push(request);
        if (this.mute && request.t !== "hello") this.held.push([route, request]);
        else this.reply(route, request);
      });
    });
    return this;
  }

  /** Отвечает на всё, что придержал. */
  release(): void {
    this.mute = false;
    this.held.splice(0).forEach(([route, request]) => this.reply(route, request));
  }
  private reply(route: WebSocketRoute, request: Request): void {
    this.asker = route;
    this.answer(request);
    this.asker = null;
  }
  cut(): void {
    this.down = true;
    for (const route of this.routes) void route.close();
    this.routes.clear();
  }
  send(message: ServerMessage): void {
    const personal = ["welcome", "ok", "error", "code"].includes(message.t);
    if (message.t === "welcome") this.routes.add(this.asker!);
    for (const route of personal ? [this.asker!] : this.routes) route.send(JSON.stringify(message));
  }
  get lobby(): Lobby {
    const { me, friends, requests, sent, challenges } = this;
    return { me, friends, requests, sent, challenges };
  }
  /** Что-то изменилось без нашей просьбы: friend зашёл, позвал, ответил. */
  update(change: () => void): void {
    change();
    this.send({ t: "lobby", ...this.lobby });
  }
  invite(from: Person, options: Partial<Challenge> = {}): Challenge {
    const challenge = { ...TEN, id: `call-${++this.count}`, from, to: this.me, at: Date.now(), rematchOf: null, ...options };
    this.update(() => this.challenges.push(challenge));
    return challenge;
  }
  begin(rival: Person): void {
    this.challenges = [];
    this.game = {
      id: `game-${++this.count}`, white: this.me, black: rival, time: TEN.time, rated: true, moves: [], clocks: { w: 600_000, b: 600_000, running: null },
      firstMove: 60_000, draw: null, away: { w: null, b: null }, startedAt: Date.now(), over: null,
    };
    this.send({ t: "game", game: this.game });
    this.send({ t: "lobby", ...this.lobby });
  }

  private answer(request: Request): void {
    const { id } = request;
    const fail = (code: ErrorCode, text: string) => this.send({ t: "error", id, code, text });
    const done = () => {
      // Порядок в договоре не задан: пусть бывает и такой, и такой.
      const both: ServerMessage[] = [{ t: "lobby", ...this.lobby }, { t: "ok", id }];
      (id % 2 ? both : both.reverse()).forEach((message) => this.send(message));
    };
    if (this.refusal && request.t !== "hello") {
      const [code, text] = this.refusal;
      this.refusal = null;
      return fail(code, text);
    }
    const drop = <T extends { id: string }>(list: T[], gone: string) => list.filter((each) => each.id !== gone);
    switch (request.t) {
      case "hello":
        if (request.token !== "secret") return fail("token", "Сервер не узнал это устройство");
        this.send({ t: "welcome", game: this.game, ...this.lobby });
        return this.send({ t: "ok", id });
      case "register":
        if (this.people.some(({ name }) => nameKey(name) === nameKey(request.name))) return fail("name-taken", "Такой ник уже занят. Придумай другой");
        this.me = { ...person(request.name), games: 0 };
        this.send({ t: "welcome", token: "secret", game: null, ...this.lobby });
        return this.send({ t: "ok", id });
      case "login":
        if (request.code.toUpperCase() !== CODE) return fail("code-bad", "Такого кода нет или он устарел");
        this.send({ t: "welcome", token: "secret", game: null, ...this.lobby });
        return this.send({ t: "ok", id });
      case "link":
        return this.send({ t: "code", id, code: CODE, until: Date.now() + 600_000 });
      case "rename":
        if (this.people.some(({ name }) => nameKey(name) === nameKey(request.name))) return fail("name-taken", "Такой ник уже занят. Придумай другой");
        this.me = { ...this.me, name: request.name };
        return done();
      case "add": {
        const found = this.people.find(({ name }) => nameKey(name) === nameKey(request.name));
        if (!found) return fail("nobody", `Ника ${request.name} нет. Проверь, как он пишется`);
        if (this.requests.some((each) => each.id === found.id)) {
          this.requests = drop(this.requests, found.id);
          this.friends = [...this.friends, friend(found.name, { online: true, rating: found.rating })];
        } else this.sent = [...this.sent, found];
        return done();
      }
      case "answer": {
        const from = this.requests.find((each) => each.id === request.person)!;
        this.requests = drop(this.requests, request.person);
        if (request.yes) this.friends = [...this.friends, friend(from.name, { online: true, rating: from.rating })];
        return done();
      }
      case "remove":
        this.friends = drop(this.friends, request.person);
        this.sent = drop(this.sent, request.person);
        return done();
      case "challenge": {
        const to = this.friends.find((each) => each.id === request.to)!;
        const { time, color, rated } = request;
        this.challenges = [...this.challenges, { time, color, rated, id: `call-${++this.count}`, from: this.me, to, at: Date.now(), rematchOf: null }];
        return done();
      }
      case "accept": {
        const taken = this.challenges.find((each) => each.id === request.challenge);
        if (!taken) return fail("gone", "Этот вызов уже не действует");
        if (this.friends.find((each) => each.id === taken.from.id)?.online === false) {
          this.challenges = this.challenges.map((each) => (each === taken ? { ...each, accepted: true } : each));
          return done();
        }
        this.send({ t: "ok", id });
        return this.begin(taken.from);
      }
      case "decline":
        this.challenges = drop(this.challenges, request.challenge);
        return done();
      default:
        return this.send({ t: "ok", id });
    }
  }
}

export const FRIENDS = (): Friend[] => [
  friend("KnightRun", { rating: 790, online: true, score: { won: 3, lost: 1, drawn: 2 } }),
  friend("Ladya4", { rating: 1015, online: true, playing: true, score: { won: 0, lost: 4, drawn: 0 } }),
  friend("slonoboy", { rating: 655, seen: Date.now() - 23 * 60_000 }),
  friend("Бабушка_Лида1945", { rating: 1240, seen: Date.now() - 11 * HOUR, score: { won: 12, lost: 10, drawn: 3 } }),
  friend("ёжик", { seen: Date.now() - 50 * HOUR }),
];
