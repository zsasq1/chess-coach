import { DurableObject } from "cloudflare:workers";
import { Chess } from "chess.js";
import {
  nameKey, nameProblem, PING, PONG, PROTOCOL, TOO_MANY_DEVICES,
  type ChallengeOptions, type Clocks, type Color, type EndReason, type Gap, type LiveGame, type Lobby, type Request as Ask, type ServerMessage,
} from "../../lib/friends/protocol";
import { readSettings, type Env, type Settings } from "./config";
import { parse, Refusal } from "./messages";
import { canMate, charge, elo, ending, LAG_MS, other, ownMoves, turnAt } from "./rules";
import { Store, type GameRow } from "./store";

const MAX_BYTES = 4096;
/** Сообщений с одного соединения: сколько можно сразу и сколько в секунду потом. */
const BURST = 40;
const PER_SECOND = 8;
/** Списки целиком уходят одним сообщением, а плохая сеть пропускает через соединение около 16 КБ. */
const MAX_FRIENDS = 50;
const MAX_INVITES = 20;
const ARCHIVE_PAGE = 3;
const MAX_DEVICES = 10;
const HOUR = 60 * 60_000;
/** Без знаков, которые легко спутать: 0 и O, 1, I и L, 2 и Z, 5 и S, 8 и B, U и V. */
const CODE_LETTERS = "34679ACDEFGHJKMNPQRTWXY";
/** Код могут набрать в русской раскладке: эти буквы выглядят так же. */
const LOOKALIKE: Record<string, string> = { А: "A", С: "C", Е: "E", Н: "H", К: "K", М: "M", Р: "P", Т: "T", Х: "X", У: "Y" };

/** Соединение одного устройства. person — null, пока оно не представилось. shown — сайт на экране. Лежит и в самом соединении: память объекта за время сна пропадает. */
type Seat = { person: string | null; ip: string; since: number; heard: number; shown?: boolean };
type Of<T extends Ask["t"]> = Extract<Ask, { t: T }>;

const GONE = "Этой партии уже нет";
const OVER = "Партия уже закончилась";

async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
const randomHex = (): string => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
function randomCode(): string {
  let code = "";
  // Байты с хвоста отбрасываем: иначе первые буквы выпадали бы чаще.
  while (code.length < 8) for (const byte of crypto.getRandomValues(new Uint8Array(16))) if (byte < 253 && code.length < 8) code += CODE_LETTERS[byte % 23];
  return code;
}
const cleanCode = (code: string): string => Array.from(code.toUpperCase(), (letter) => LOOKALIKE[letter] ?? letter).join("").replace(/[^A-Z0-9]/g, "");
/** Одному дому провайдер даёт целый блок адресов IPv6: считаем его за один. */
const network = (ip: string): string => (ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip);

const movesOf = (game: GameRow): string[] => (game.moves ? game.moves.split(" ") : []);
const colorIn = (game: GameRow, person: string): Color => (game.white === person ? "w" : "b");
const personOf = (game: GameRow, color: Color): string => (color === "w" ? game.white : game.black);

/** Один на всех: соединения, друзья, вызовы и партии. Между сообщениями спит, поэтому всё важное — в базе. */
export class Hall extends DurableObject<Env> {
  private readonly settings: Settings;
  private readonly store: Store;
  private readonly seats = new Map<WebSocket, Seat>();
  private readonly floods = new WeakMap<WebSocket, { left: number; at: number }>();
  /** Позиции идущих партий, чтобы не разыгрывать все ходы заново на каждый новый. */
  private readonly boards = new Map<string, { chess: Chess; ply: number }>();
  private outbox: [WebSocket, ServerMessage][] = [];
  /** У кого изменились списки: в конце обработки каждый получит их один раз. */
  private readonly touched = new Set<string>();
  private now = Date.now();
  /** На когда поставлен будильник; null — после сна неизвестно. */
  private alarmAt: number | null = null;
  private troubled = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.settings = readSettings(env);
    this.store = new Store(ctx.storage.sql);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    for (const ws of ctx.getWebSockets()) {
      const seat = ws.deserializeAttachment() as Seat | null;
      if (seat && ws.readyState === WebSocket.OPEN) this.seats.set(ws, seat);
    }
    this.log("объект проснулся, соединений:", this.seats.size);
    // После перезапуска соединений нет, и об обрыве никто не сообщит.
    const lost = this.store.present().filter((person) => !this.online(person));
    if (lost.length) this.run(() => lost.forEach((person) => this.leave(person, this.now)));
  }

  /** Журнал для разбора жалоб: включается только на время (`--var LOG:1`). Без ников, адресов и содержания: от номера игрока четыре знака. */
  private log(...what: unknown[]): void {
    if (this.env.LOG) console.log(...what);
  }
  /** Игрок в журнале: номер и сколько секунд молчит каждое его устройство. */
  private mark(person: string): string {
    const devices = this.socketsOf(person).map((ws) => `${Math.round((this.now - this.heard(ws, this.seats.get(ws)!)) / 1000)}с`);
    return `${person.slice(0, 4)}[${devices.join(",") || "не в сети"}]`;
  }

  async fetch(request: Request): Promise<Response> {
    this.now = Date.now();
    const address = network(request.headers.get("CF-Connecting-IP") ?? "local");
    const ip = (await sha256(this.store.salt(this.now, randomHex) + address)).slice(0, 32);
    if ([...this.seats.values()].filter((seat) => seat.ip === ip).length >= this.settings.SOCKET_LIMIT) return new Response("Слишком много соединений", { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.sit(server, { person: null, ip, since: this.now, heard: this.now });
    this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    this.now = Date.now();
    if (!this.seats.has(ws)) return;
    if (typeof data !== "string" || data.length > MAX_BYTES) return this.drop(ws, 1009, "Слишком большое сообщение");
    const flood = this.flood(ws);
    if (flood === "close") return this.drop(ws, 1008, "Слишком много сообщений");
    const { id, message } = parse(data);
    const refuse = ({ code, message: text }: Refusal) => {
      this.log("отказ", message?.t ?? "?", code, this.seats.get(ws)?.person?.slice(0, 4) ?? "-");
      this.post(ws, { t: "error", id, code, text });
    };
    if (flood === "wait") return refuse(new Refusal("limit", "Слишком часто. Подожди немного"));
    if (!message) return refuse(new Refusal("bad", "Сервер не понял запрос. Обнови страницу"));

    try {
      // Хэш считается не сразу, поэтому все, кому он нужен, берут его до начала работы: дальше ничего не прерывается.
      const secret = message.t === "hello" ? message.token : message.t === "login" ? cleanCode(message.code) : message.t === "link" ? randomCode() : null;
      const fresh = message.t === "register" || message.t === "login" ? randomHex() : null;
      const hash = secret === null ? "" : await sha256(secret);
      const freshHash = fresh === null ? "" : await sha256(fresh);
      const seat = this.seats.get(ws);
      if (!seat) return;
      this.hear(ws, seat);
      this.settle();
      // Отдельно от самой просьбы: если в ней откажем, ушедшие всё равно ушли.
      if (message.t !== "move") this.run(() => this.sweep());
      if (!this.seats.has(ws)) return;

      if (message.t === "hello" || message.t === "register" || message.t === "login") {
        if (seat.person) throw new Refusal("bad", "Вход уже выполнен");
        if (message.v !== PROTOCOL) throw new Refusal("version", "Вышла новая версия сайта. Обнови страницу");
        if (message.t === "login") {
          // Считаем и удачные попытки: со своим кодом под рукой счётчик иначе обнулялся бы.
          const tries = this.store.hit(`login:${seat.ip}`, this.now, HOUR);
          if (tries > this.settings.LOGIN_LIMIT) throw new Refusal("limit", "Слишком много попыток. Попробуй через час");
        }
        this.run(() => this.enter(ws, seat, message, hash, fresh, freshHash));
        this.run(() => this.meet(ws));
        const { person } = this.seats.get(ws)!;
        if (person) this.log("вход", message.t, this.mark(person), "вызовов ему:", this.store.challenges(person, this.freshChallenge).filter(({ to }) => to.id === person).length);
        this.post(ws, { t: "ok", id: message.id });
      } else if (!seat.person) throw new Refusal("bad", "Сначала нужно войти");
      else if (message.t === "move") this.move(ws, seat.person, message);
      else {
        const me = seat.person;
        this.run(() => this.handle(ws, me, message, secret, hash));
        if (message.t === "challenge") this.log("вызов", this.mark(me), "→", this.mark(message.to));
        else if (message.t !== "archive") this.log(message.t, this.mark(me));
        // ok — после списков и партии: к этому времени сайт уже видит, что изменилось. Ответ на link — сам код.
        if (message.t !== "link") this.post(ws, { t: "ok", id: message.id });
      }
    } catch (error) {
      if (error instanceof Refusal) {
        refuse(error);
        const game = error.resync && this.store.game(error.resync);
        if (game) this.post(ws, { t: "game", game: this.live(game) });
        return;
      }
      console.error(error);
      this.boards.clear();
      refuse(new Refusal("bad", "На сервере что-то сломалось. Попробуй ещё раз"));
      // Кто что успел увидеть, уже неизвестно: после нового входа сайт получит всё заново.
      this.drop(ws, 1011, "Ошибка сервера");
      // Соперник мог увидеть ход, который не записался.
      const game = message.t === "move" && this.store.game(message.game);
      if (game) this.run(() => this.tellBoth(game, { t: "game", game: this.live(game) }));
    }
  }

  webSocketClose(ws: WebSocket, _code?: number, _reason?: string, clean = false): void {
    this.now = Date.now();
    const seat = this.seats.get(ws);
    // Обрыв заметен не сразу: игрока не было уже с последнего раза, когда его слышали.
    const left = seat && !clean ? this.heard(ws, seat) : this.now;
    // Закрываем и со своей стороны: сам сервер отвечает на прощание не всегда.
    this.close(ws);
    if (seat?.person) this.log("закрыто", this.mark(seat.person));
    if (seat?.person && !this.online(seat.person)) this.run(() => this.leave(seat.person!, left));
  }
  webSocketError(ws: WebSocket): void {
    this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    this.now = Date.now();
    this.alarmAt = null;
    this.troubled = false;
    try {
      this.settle();
      this.run(() => {
        this.sweep();
        this.store.expireChallenges(this.now - this.settings.CHALLENGE_MS).forEach((person) => this.touched.add(person));
      });
    } catch (error) {
      // Повторы самого Cloudflare кончаются после шестого, а будильник нужен всегда.
      console.error(error);
      this.troubled = true;
      this.schedule();
    }
  }

  // Соединения

  private sit(ws: WebSocket, seat: Seat): void {
    this.seats.set(ws, seat);
    ws.serializeAttachment(seat);
  }
  private hear(ws: WebSocket, seat: Seat): void {
    if (this.now - seat.heard > 1000) this.sit(ws, { ...seat, heard: this.now });
  }
  /** Когда от устройства последний раз что-то приходило. На ping сервер отвечает во сне и сам его не видит. */
  private heard(ws: WebSocket, seat: Seat): number {
    return Math.max(seat.heard, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
  }
  private socketsOf(person: string): WebSocket[] {
    return [...this.seats].filter(([, seat]) => seat.person === person).map(([ws]) => ws);
  }
  private online(person: string): boolean {
    return [...this.seats.values()].some((seat) => seat.person === person);
  }
  /** Сайт открыт на экране, а не только что свёрнут. Когда его развернут, он поздоровается снова. */
  private here(person: string): boolean {
    return this.socketsOf(person).some((ws) => this.heard(ws, this.seats.get(ws)!) + this.settings.HERE_MS > this.now);
  }
  private drop(ws: WebSocket, code: number, reason: string): void {
    const person = this.seats.get(ws)?.person;
    this.close(ws, code, reason);
    if (person && !this.online(person)) this.run(() => this.leave(person, this.now));
  }
  private close(ws: WebSocket, code?: number, reason?: string): void {
    this.seats.delete(ws);
    try {
      ws.serializeAttachment(null);
      ws.close(code, reason);
    } catch {
      // Соединения уже нет.
    }
  }
  private flood(ws: WebSocket): "wait" | "close" | null {
    const flood = this.floods.get(ws) ?? { left: BURST, at: this.now };
    flood.left = Math.min(BURST, flood.left + ((this.now - flood.at) / 1000) * PER_SECOND) - 1;
    flood.at = this.now;
    this.floods.set(ws, flood);
    return flood.left < -BURST ? "close" : flood.left < 0 ? "wait" : null;
  }
  /** Сколько можно молчать. Посреди партии обрыв важно заметить быстро, а свёрнутый сайт отзывается редко. */
  private patience(seat: Seat, playing: Set<string>): number {
    const { HERE_MS, SILENT_MS } = this.settings;
    return seat.shown && playing.has(seat.person!) ? HERE_MS : SILENT_MS;
  }
  private playing(): Set<string> {
    return new Set(this.store.allRunning().flatMap(({ white, black }) => [white, black]));
  }
  /** Телефон об обрыве не сообщает: кто долго молчит, того уже нет. */
  private sweep(): void {
    const lost = new Map<string, number>();
    const playing = this.playing();
    for (const [ws, seat] of [...this.seats]) {
      const heard = this.heard(ws, seat);
      if (!seat.person && seat.since + this.settings.HELLO_MS <= this.now) this.close(ws, 4001, "Нет входа");
      else if (seat.person && heard + this.patience(seat, playing) <= this.now) {
        this.log("молчит дольше срока", seat.person.slice(0, 4));
        this.close(ws, 4002, "Нет связи");
        lost.set(seat.person, Math.max(heard, lost.get(seat.person) ?? 0));
      }
    }
    for (const [person, heard] of lost) if (!this.online(person)) this.leave(person, heard);
  }

  private post(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Соединение только что закрылось: об этом придёт отдельное событие.
    }
  }
  private send(ws: WebSocket, message: ServerMessage): void {
    this.outbox.push([ws, message]);
  }
  private tell(person: string, message: ServerMessage): void {
    for (const ws of this.socketsOf(person)) this.send(ws, message);
  }
  private tellBoth(game: GameRow, message: ServerMessage): void {
    this.tell(game.white, message);
    this.tell(game.black, message);
  }
  private touchFriends(person: string): void {
    for (const friend of this.store.friendIds(person)) this.touched.add(friend);
  }

  /** Меняет всё или ничего: после ошибки база прежняя и никто ничего не получает. */
  private run(work: () => void): void {
    this.outbox = [];
    this.touched.clear();
    this.ctx.storage.transactionSync(work);
    for (const person of this.touched) if (this.online(person)) this.tell(person, { t: "lobby", ...this.lobby(person) });
    for (const [ws, message] of this.outbox) this.post(ws, message);
    this.outbox = [];
    this.schedule();
  }

  /** Партии, у которых вышло время. Будильник может опоздать, поэтому проверяем и перед каждым сообщением. */
  private settle(): void {
    for (const { id, due } of this.store.allRunning()) {
      if (due > this.now) continue;
      try {
        this.run(() => {
          const game = this.store.game(id)!;
          if (!this.doubtful(game)) return this.flag(game);
          game.due = this.now + this.settings.DOUBT_MS;
          this.store.saveGame(game);
        });
      } catch (error) {
        // Одна сломанная партия не должна мешать остальным.
        console.error(error);
        this.troubled = true;
      }
    }
  }

  /** Ставит будильник на ближайшее дело. Лишний раз не переставляет: каждая перестановка — запись. */
  private schedule(): void {
    const { HELLO_MS, CHALLENGE_MS } = this.settings;
    let next = Math.min(this.store.oldestChallenge() + CHALLENGE_MS, ...this.store.allRunning().map(({ due }) => due));
    const playing = this.playing();
    const here = new Set([...this.seats.values()].map((seat) => seat.person));
    // Обрыв ищем, только пока он кому-то важен: сопернику или друзьям на связи.
    const matters = new Map<string, boolean>();
    for (const [ws, seat] of this.seats) {
      if (!seat.person) {
        next = Math.min(next, seat.since + HELLO_MS);
        continue;
      }
      if (!matters.has(seat.person)) matters.set(seat.person, playing.has(seat.person) || this.store.friendIds(seat.person).some((friend) => here.has(friend)));
      if (matters.get(seat.person)) next = Math.min(next, this.heard(ws, seat) + this.patience(seat, playing));
    }
    if (this.troubled) next = Math.max(next, this.now + 10_000);
    this.wake(next);
  }
  private wake(at: number): void {
    // Прошедший срок значит, что будильник пропал.
    if (at === Infinity || (this.alarmAt !== null && this.alarmAt <= at && this.alarmAt > this.now - 5000)) return;
    this.alarmAt = at;
    void this.ctx.storage.setAlarm(at);
  }

  // Вход и списки

  private enter(ws: WebSocket, seat: Seat, message: Of<"hello" | "register" | "login">, hash: string, token: string | null, tokenHash: string): void {
    let person: string | null;
    if (message.t === "register") {
      const { name, key } = this.freeName(message.name, null);
      const limit = `register:${seat.ip}`;
      if (this.store.count(limit, this.now) >= this.settings.REGISTER_LIMIT) throw new Refusal("limit", "С этой сети сегодня уже много новых ников. Попробуй завтра");
      this.store.hit(limit, this.now, 24 * HOUR);
      person = crypto.randomUUID();
      this.store.addPlayer(person, name, key, this.now);
    } else if (message.t === "login") {
      person = this.store.takeCode(hash, this.now);
      if (!person) throw new Refusal("code-bad", "Код не подошёл или устарел. Получи новый на первом устройстве");
    } else {
      person = this.store.byKey(hash, this.now);
      if (!person) throw new Refusal("token", "Этот вход больше не действует. Выбери ник или введи код");
    }
    if (token) this.store.addKey(tokenHash, person, this.now);

    this.store.forgetAgreed(this.now - this.settings.AGREED_MS);
    const lastHeard = (device: WebSocket) => this.heard(device, this.seats.get(device)!);
    const devices = this.socketsOf(person).sort((a, b) => lastHeard(b) - lastHeard(a));
    // Партия, которая закончилась, пока устройство было без связи: её итог игрок ещё не видел.
    const known = Math.max(this.store.player(person)!.seen, ...devices.map(lastHeard));
    const missed = this.store.lastFinished(person, Math.max(known - 1, this.now - HOUR));
    for (const extra of devices.slice(MAX_DEVICES - 1)) this.close(extra, TOO_MANY_DEVICES, "Слишком много устройств");
    if (message.t === "hello" && message.gap) this.pardon(person, message.gap, devices.length ? lastHeard(devices[0]) : 0);
    if (!devices.length) this.arrive(person);
    this.sit(ws, { ...seat, person, heard: this.now, ...(message.t === "hello" && message.shown && { shown: true }) });
    const game = this.store.running(person) ?? missed;
    this.send(ws, { t: "welcome", ...(token && { token }), game: game && this.live(game), ...this.lobby(person) });
  }

  /** Вызов уже принят, и ждали только этого игрока: партия начинается сама. */
  private meet(ws: WebSocket): void {
    const person = this.seats.get(ws)?.person;
    if (!person) return;
    const agreed = this.store.challenges(person, this.freshChallenge).find(({ accepted, from, to }) =>
      accepted && [from, to].every(({ id }) => this.here(id) && !this.store.running(id)));
    if (agreed) this.start(agreed.from.id, agreed.to.id, agreed);
  }

  private arrive(person: string): void {
    this.store.arrive(person, this.now);
    this.setAway(person, null);
    this.touchFriends(person);
  }
  private leave(person: string, at: number): void {
    if (!this.store.leave(person, at)) return;
    this.setAway(person, at);
    this.touchFriends(person);
  }
  private setAway(person: string, at: number | null): void {
    const game = this.store.running(person);
    if (!game) return;
    // Вернулся: его часы идут с того же места, на котором встали.
    if (at === null) game.turn_at += this.paused(game);
    game[`${colorIn(game, person)}_away`] = at;
    this.retime(game);
  }
  /** Связь у игрока пропадала, а сервер об этом не знал или узнал поздно. Время без неё в счёт не идёт. heard — когда его слышали до обрыва. */
  private pardon(person: string, { game: id, ply: seen, ms }: Gap, heard: number): void {
    const game = this.store.running(person);
    if (game?.id !== id) return;
    const ply = movesOf(game).length;
    const color = colorIn(game, person);
    if (turnAt(ply) !== color) return;
    // Последнего хода друга он не видел — значит, думать ещё не начинал.
    const since = seen < ply ? game.turn_at : Math.max(game.turn_at, heard, this.now - ms);
    if (since >= this.now) return;
    this.log("без связи", person.slice(0, 4), `${this.now - since}мс`, seen < ply ? "хода не видел" : "");
    if (game[`${color}_away`] === null) game.turn_at += this.now - since;
    // Уже числится пропавшим, но когда пропал, сам он знает точнее. Часы пустит возвращение.
    else game[`${color}_away`] = since;
    this.retime(game);
  }
  /** Часы пошли иначе: новый срок, и оба видят новое время. */
  private retime(game: GameRow): void {
    game.due = this.dueOf(game);
    this.store.saveGame(game);
    this.tellBoth(game, { t: "away", game: game.id, away: this.away(game), clocks: this.clocks(game) });
  }

  private lobby(person: string): Lobby {
    const { id, name, rating, games } = this.store.player(person)!;
    const playing = this.playing();
    return {
      me: { id, name, rating, games },
      friends: this.store.friends(person).map((friend) => {
        const online = this.online(friend.id);
        return { ...friend, online, playing: playing.has(friend.id), seen: online ? this.now : friend.seen };
      }),
      requests: this.store.requests(person),
      sent: this.store.sent(person),
      challenges: this.store.challenges(person, this.freshChallenge),
    };
  }
  /** Вызовы не новее этого уже просрочены. */
  private get freshChallenge(): number {
    return this.now - this.settings.CHALLENGE_MS;
  }

  private freeName(wanted: string, mine: string | null): { name: string; key: string } {
    const name = wanted.trim().normalize("NFC");
    const problem = nameProblem(name);
    if (problem) throw new Refusal("name-bad", problem);
    const key = nameKey(name);
    const owner = this.store.byName(key);
    if (owner && owner !== mine) throw new Refusal("name-taken", "Такой ник уже занят");
    return { name, key };
  }

  /** Всё, кроме входа и хода. */
  private handle(ws: WebSocket, me: string, message: Ask, secret: string | null, hash: string): void {
    const touch = (...people: string[]) => people.forEach((person) => this.touched.add(person));
    switch (message.t) {
      case "shown":
        this.sit(ws, { ...this.seats.get(ws)!, shown: message.yes });
        break;
      case "link": {
        const until = this.now + this.settings.CODE_MS;
        this.store.setCode(me, hash, until);
        this.send(ws, { t: "code", id: message.id, code: secret!, until });
        break;
      }
      case "rename": {
        const { name, key } = this.freeName(message.name, me);
        if (this.store.hit(`rename:${me}`, this.now, HOUR) > 5) throw new Refusal("limit", "Ник меняется слишком часто. Попробуй через час");
        this.store.rename(me, name, key);
        touch(me, ...this.store.requests(me).map(({ id }) => id), ...this.store.sent(me).map(({ id }) => id));
        this.touchFriends(me);
        break;
      }
      case "add":
        touch(me, this.add(me, message.name));
        break;
      case "answer":
        if (!this.store.isInvited(message.person, me)) throw new Refusal("gone", "Этого приглашения уже нет");
        if (message.yes) this.befriend(me, message.person);
        else this.store.uninvite(message.person, me);
        touch(me, message.person);
        break;
      case "remove":
        this.store.unfriend(me, message.person);
        this.store.uninvite(me, message.person);
        touch(me, message.person);
        break;
      case "challenge": {
        if (message.time.base < this.settings.MIN_BASE) throw new Refusal("bad", "Такое время поставить нельзя");
        const { time, color, rated, to } = message;
        this.challenge(me, to, { time, color, rated }, null);
        break;
      }
      case "rematch":
        this.rematch(me, this.mine(message.game, me));
        break;
      case "accept": {
        const challenge = this.store.challenge(message.challenge, this.freshChallenge);
        if (challenge?.to.id !== me) throw new Refusal("gone", "Этого вызова уже нет");
        // Вызвавший часто тут же сворачивает сайт, чтобы написать другу. Согласие его дождётся.
        if (this.here(challenge.from.id) || this.store.running(me)) this.start(challenge.from.id, me, challenge);
        else {
          this.store.agree(challenge.id, this.now);
          touch(challenge.from.id, me);
        }
        break;
      }
      case "decline": {
        const challenge = this.store.challenge(message.challenge, this.freshChallenge);
        if (!challenge || (challenge.to.id !== me && challenge.from.id !== me)) throw new Refusal("gone", "Этого вызова уже нет");
        this.store.removeChallenge(challenge.id);
        if (challenge.to.id === me) this.tell(challenge.from.id, { t: "declined", challenge: challenge.id, by: challenge.to });
        touch(challenge.from.id, challenge.to.id);
        break;
      }
      case "resign": {
        const game = this.going(message.game, me);
        // До первых ходов партия ещё не началась: сдача её просто отменяет.
        if (movesOf(game).length < 2) this.finish(game, null, "aborted");
        else this.finish(game, other(colorIn(game, me)), "resign");
        break;
      }
      case "draw":
        this.draw(this.going(message.game, me), me, message.yes);
        break;
      case "claim": {
        const game = this.going(message.game, me);
        const mine = colorIn(game, me);
        const away = game[`${other(mine)}_away`];
        if (away === null) throw new Refusal("bad", "Друг на связи: партия продолжается");
        if (this.now - away < this.settings.CLAIM_AFTER_MS) throw new Refusal("bad", "Друг ещё может вернуться. Подожди немного");
        if (movesOf(game).length < 2) this.finish(game, null, "aborted");
        else this.finish(game, mine, "left");
        break;
      }
      case "archive": {
        const games = this.store.archive(me, message.after);
        this.send(ws, { t: "archive", games: games.slice(0, ARCHIVE_PAGE).map((game) => this.live(game)), more: games.length > ARCHIVE_PAGE });
        break;
      }
    }
  }

  /** Возвращает того, кого позвали. */
  private add(me: string, name: string): string {
    if (this.store.hit(`add:${me}`, this.now, HOUR) > 100) throw new Refusal("limit", "Слишком много приглашений. Попробуй через час");
    const person = this.store.byName(nameKey(name.trim()));
    if (!person) throw new Refusal("nobody", "Нет игрока с таким ником. Проверь, как он пишется");
    if (person === me) throw new Refusal("self", "Это твой ник. Введи ник друга");
    if (this.store.areFriends(me, person)) throw new Refusal("already", "Вы уже друзья");
    if (this.store.isInvited(person, me)) {
      this.befriend(me, person);
      return person;
    }
    if (this.store.isInvited(me, person)) throw new Refusal("already", "Приглашение уже отправлено");
    if (this.store.sent(me).length >= MAX_INVITES) throw new Refusal("limit", "Слишком много приглашений без ответа. Отзови лишние");
    if (this.store.requests(person).length >= MAX_FRIENDS) throw new Refusal("limit", "У этого игрока слишком много приглашений. Попробуй позже");
    this.store.invite(me, person, this.now);
    return person;
  }
  private befriend(me: string, person: string): void {
    if (this.store.friendIds(me).length >= MAX_FRIENDS) throw new Refusal("limit", `Друзей может быть не больше ${MAX_FRIENDS}`);
    if (this.store.friendIds(person).length >= MAX_FRIENDS) throw new Refusal("limit", "У этого игрока уже слишком много друзей");
    this.store.befriend(me, person, this.now);
  }

  private challenge(me: string, to: string, options: ChallengeOptions, rematchOf: string | null): void {
    if (!this.store.areFriends(me, to)) throw new Refusal("nobody", "Вызвать можно только друга");
    if (this.store.running(me)) throw new Refusal("busy", "Сначала закончи свою партию");
    this.store.addChallenge(crypto.randomUUID(), me, to, options, rematchOf, this.now);
    this.touched.add(me).add(to);
  }

  /** Встречный реванш сразу начинает партию, иначе это обычный вызов с теми же условиями и другим цветом. */
  private rematch(me: string, game: GameRow): void {
    if (game.over_at === null) throw new Refusal("busy", "Партия ещё идёт");
    const color = colorIn(game, me);
    const rival = personOf(game, other(color));
    const counter = this.store.rematchFrom(rival, me, game.id, this.freshChallenge);
    if (counter) return this.start(rival, me, counter);
    if (this.store.rematchFrom(me, rival, game.id, this.freshChallenge)) return;
    this.challenge(me, rival, { time: { base: game.base, inc: game.inc }, color: other(color), rated: game.rated === 1 }, game.id);
  }

  // Партия

  private start(from: string, me: string, { time, color, rated }: ChallengeOptions): void {
    if (this.store.running(me)) throw new Refusal("busy", "Сначала закончи свою партию");
    const { name } = this.store.person(from);
    if (this.store.running(from)) throw new Refusal("busy", `${name} сейчас играет. Попробуй позже`);
    if (!this.online(from)) throw new Refusal("offline", `${name} сейчас не на связи. Попробуй позже`);
    const first = color === "random" ? turnAt(crypto.getRandomValues(new Uint8Array(1))[0]) : color;
    const [white, black] = first === "w" ? [from, me] : [me, from];
    const game: GameRow = {
      id: crypto.randomUUID(), white, black, base: time.base, inc: time.inc, rated: Number(rated),
      w_rating: this.store.person(white).rating, b_rating: this.store.person(black).rating, started: this.now,
      moves: "", w_ms: time.base * 1000, b_ms: time.base * 1000, turn_at: this.now, due: this.now + this.settings.FIRST_MOVE_MS,
      draw: null, w_asked: -1, b_asked: -1, w_away: null, b_away: null,
      over_at: null, winner: null, reason: null, w_after: null, b_after: null,
    };
    this.store.addGame(game);
    this.tellBoth(game, { t: "game", game: this.live(game) });
    for (const person of [white, black]) {
      this.store.clearChallenges(person).forEach((other) => this.touched.add(other));
      this.touched.add(person);
      this.touchFriends(person);
    }
  }

  /** Партия, в которой игрок участвует. О чужой он не узнаёт даже, что она есть. */
  private mine(id: string, me: string): GameRow {
    const game = this.store.game(id);
    if (!game || (game.white !== me && game.black !== me)) throw new Refusal("gone", GONE);
    return game;
  }
  private going(id: string, me: string): GameRow {
    const game = this.mine(id, me);
    if (game.over_at !== null) throw new Refusal("gone", OVER, id);
    return game;
  }

  /** Самый частый путь и самый быстрый: сначала обоим уходит ход, потом он пишется в базу. */
  private move(ws: WebSocket, me: string, { id, game: gameId, ply, uci, spent }: Of<"move">): void {
    const game = this.mine(gameId, me);
    const moves = movesOf(game);
    const color = colorIn(game, me);
    // Сайт переслал ход после обрыва, а он уже принят.
    if (moves[ply] === uci && turnAt(ply) === color) return this.post(ws, { t: "ok", id });
    if (game.over_at !== null) throw new Refusal("illegal", OVER, gameId);
    if (ply !== moves.length || turnAt(ply) !== color) throw new Refusal("illegal", "Сейчас не твой ход", gameId);
    const board = this.board(game, moves);
    // chess.js бросает ошибку на невозможный ход и молча терпит лишнее превращение.
    const legal = board.chess.moves({ verbose: true, square: uci.slice(0, 2) as "a1" }).some(({ lan }) => lan === uci);
    if (!legal) throw new Refusal("illegal", "Так пойти нельзя", gameId);

    // Пока оба не сходили, часы стоят.
    if (ply >= 2) {
      const left = game[`${color}_ms`] - charge(this.now - game.turn_at, spent);
      if (left <= 0) {
        this.run(() => this.flag(game));
        throw new Refusal("illegal", "Время вышло", gameId);
      }
      game[`${color}_ms`] = Math.round(left) + game.inc * 1000;
    }
    board.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    board.ply++;
    game.moves = moves.length ? `${game.moves} ${uci}` : uci;
    game.turn_at = this.now;
    game.due = this.dueOf(game);
    // Ответный ход — это отказ от ничьей.
    const declined = game.draw === other(color);
    if (declined) game.draw = null;

    const moved: ServerMessage = { t: "moved", game: gameId, ply, uci, clocks: this.clocks(game), firstMove: this.firstMove(game) };
    for (const person of [personOf(game, other(color)), me]) {
      for (const device of this.socketsOf(person)) {
        this.post(device, moved);
        if (declined) this.post(device, { t: "draw", game: gameId, draw: null });
      }
    }
    this.post(ws, { t: "ok", id });

    const reason = ending(board.chess);
    if (reason) this.run(() => this.finish(game, reason === "mate" ? color : null, reason));
    else {
      this.store.saveGame(game);
      // После сна будильник неизвестен: ставим его заново с учётом всех дел.
      if (this.alarmAt === null) this.schedule();
      else this.wake(game.due);
    }
  }

  private board(game: GameRow, moves: string[]): { chess: Chess; ply: number } {
    const known = this.boards.get(game.id);
    if (known?.ply === moves.length) return known;
    const chess = new Chess();
    for (const uci of moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const board = { chess, ply: moves.length };
    this.boards.set(game.id, board);
    return board;
  }

  private draw(game: GameRow, me: string, yes: boolean): void {
    const mine = colorIn(game, me);
    const ply = movesOf(game).length;
    if (yes && game.draw === other(mine)) return this.finish(game, null, "agreed");
    // Уже так и есть.
    if (yes ? game.draw === mine : !game.draw) return;
    if (yes) {
      if (ply < 2) throw new Refusal("bad", "Ничью можно предложить после первых ходов");
      const own = ownMoves(ply, mine);
      if (game[`${mine}_asked`] === own) throw new Refusal("limit", "Снова предложить ничью можно после своего хода");
      game[`${mine}_asked`] = own;
    }
    game.draw = yes ? mine : null;
    this.store.saveGame(game);
    this.tellBoth(game, { t: "draw", game: game.id, draw: game.draw });
  }

  /** С какого мига стоят часы того, чей ход: его нет на связи. null — идут. */
  private stopped(game: GameRow): number | null {
    const ply = movesOf(game).length;
    const away = ply < 2 ? null : game[`${turnAt(ply)}_away`];
    return away && Math.max(away, game.turn_at);
  }
  private paused(game: GameRow): number {
    return Math.max(0, this.now - (this.stopped(game) ?? this.now));
  }
  /** Когда кончится время того, чей ход, или терпение, если его нет на связи. */
  private dueOf(game: GameRow): number {
    const ply = movesOf(game).length;
    if (ply < 2) return game.turn_at + this.settings.FIRST_MOVE_MS;
    const stopped = this.stopped(game);
    return stopped === null ? game.turn_at + game[`${turnAt(ply)}_ms`] + LAG_MS : stopped + this.settings.PAUSE_MS;
  }
  /**
   * Время вышло, а был ли игрок в этот миг на связи? Открытый сайт отзывается, когда часы доходят до нуля.
   * Если молчит, ждём: он либо вернётся и скажет, сколько был без связи, либо окажется пропавшим.
   */
  private doubtful(game: GameRow): boolean {
    const ply = movesOf(game).length;
    if (ply < 2 || this.stopped(game) !== null) return false;
    const devices = this.socketsOf(personOf(game, turnAt(ply))).map((ws) => ({ ws, seat: this.seats.get(ws)! }));
    if (!devices.some(({ seat }) => seat.shown)) return false;
    return Math.max(...devices.map(({ ws, seat }) => this.heard(ws, seat))) < this.dueOf(game) - LAG_MS;
  }

  /** Срок вышел: первый ход не сделан, упал флажок или пропавший не вернулся. */
  private flag(game: GameRow): void {
    const moves = movesOf(game);
    if (moves.length < 2) return this.finish(game, null, "aborted");
    const rival = other(turnAt(moves.length));
    if (this.stopped(game) !== null) return this.finish(game, rival, "left");
    if (canMate(this.board(game, moves).chess, rival)) this.finish(game, rival, "time");
    else this.finish(game, null, "time-material");
  }

  private finish(game: GameRow, winner: Color | null, reason: EndReason): void {
    const { w, b } = this.clocks(game);
    Object.assign(game, { w_ms: w, b_ms: b, draw: null, w_away: null, b_away: null, over_at: this.now, winner, reason });
    if (reason !== "aborted") {
      const score = winner === null ? 0.5 : Number(winner === "w");
      this.store.addScore(game.white, game.black, score);
      this.store.addScore(game.black, game.white, 1 - score);
      if (game.rated) {
        const [white, black] = [this.store.player(game.white)!, this.store.player(game.black)!];
        game.w_after = elo(white.rating, black.rating, score, white.games);
        game.b_after = elo(black.rating, white.rating, 1 - score, black.games);
        this.store.rate(white.id, game.w_after);
        this.store.rate(black.id, game.b_after);
      }
    }
    this.store.finishGame(game);
    this.boards.delete(game.id);
    this.tellBoth(game, { t: "over", game: game.id, over: this.over(game)!, clocks: this.clocks(game) });
    for (const person of [game.white, game.black]) {
      this.touched.add(person);
      this.touchFriends(person);
    }
  }

  // Партия глазами сайта

  private clocks(game: GameRow): Clocks {
    const ply = movesOf(game).length;
    const clocks: Clocks = { w: game.w_ms, b: game.b_ms, running: null };
    if (game.over_at !== null || ply < 2) return clocks;
    const turn = turnAt(ply);
    clocks[turn] = Math.max(0, clocks[turn] - (this.now - game.turn_at - this.paused(game)));
    return { ...clocks, running: this.stopped(game) === null ? turn : null };
  }
  private firstMove(game: GameRow): number | null {
    return game.over_at === null && movesOf(game).length < 2 ? Math.max(0, game.due - this.now) : null;
  }
  private away({ w_away, b_away }: GameRow): LiveGame["away"] {
    return { w: w_away && this.now - w_away, b: b_away && this.now - b_away };
  }
  private over({ over_at, winner, reason, w_rating, b_rating, w_after, b_after }: GameRow): LiveGame["over"] {
    if (over_at === null) return null;
    const ratings = w_after === null || b_after === null ? null : { w: { before: w_rating, after: w_after }, b: { before: b_rating, after: b_after } };
    return { winner, reason: reason!, ratings, at: over_at };
  }
  private live(game: GameRow): LiveGame {
    return {
      id: game.id,
      white: { ...this.store.person(game.white), rating: game.w_rating },
      black: { ...this.store.person(game.black), rating: game.b_rating },
      time: { base: game.base, inc: game.inc },
      rated: game.rated === 1,
      moves: movesOf(game),
      clocks: this.clocks(game),
      firstMove: this.firstMove(game),
      draw: game.draw,
      away: this.away(game),
      startedAt: game.started,
      over: this.over(game),
    };
  }
}
