import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  PING, PONG, PROTOCOL, type ChallengeOptions, type ClientMessage, type ErrorCode, type Gap, type LiveGame, type Lobby, type ServerMessage,
} from "@/lib/friends/protocol";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Настоящий сервер (wrangler dev) на этом компьютере со своей папкой данных. */
export async function startServer(vars: Record<string, number>) {
  const data = await mkdtemp(path.join(tmpdir(), "friends-server-"));
  const port = await freePort();
  let log = "";
  let child: ReturnType<typeof spawn>;
  const start = async () => {
    child = spawn(process.execPath, ["server/dev.mjs"], {
      // Своя группа процессов: у wrangler есть дочерние, и останавливать их надо вместе.
      detached: true,
      env: { ...process.env, FRIENDS_PORT: String(port), FRIENDS_DATA: data, FRIENDS_VARS: Object.entries(vars).map((one) => one.join(":")).join(" ") },
    });
    for (const stream of [child.stdout, child.stderr]) stream?.on("data", (text) => (log += text));
    for (let i = 0; i < 240; i++) {
      if (await fetch(`http://127.0.0.1:${port}/health`).then((reply) => reply.ok, () => false)) return;
      await wait(250);
    }
    throw new Error(`Сервер не запустился:\n${log}`);
  };
  /** Обрывает всё разом, как при падении: никто ни с кем не прощается. */
  const kill = async () => {
    const gone = new Promise((resolve) => child.once("exit", resolve));
    process.kill(-child.pid!, "SIGKILL");
    await gone;
  };
  await start();
  return {
    url: `ws://127.0.0.1:${port}`,
    log: () => log,
    /** pause — сколько мс сервер лежит. */
    restart: async (pause = 0) => {
      await kill();
      await wait(pause);
      await start();
    },
    stop: async () => {
      await kill();
      await rm(data, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

type Message<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

/** Одно устройство игрока. */
export class Device {
  token = "";
  me = "";
  lobby!: Lobby;
  welcome!: Message<"welcome">;
  closed: number | null = null;
  private inbox: ServerMessage[] = [];
  private readonly checks = new Set<() => void>();
  private lastId = 0;
  private beat: ReturnType<typeof setInterval>;

  private constructor(readonly socket: WebSocket) {
    this.beat = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send(PING), 500);
    socket.onmessage = ({ data }) => {
      if (data === PONG) return;
      const message = JSON.parse(data as string) as ServerMessage;
      if (message.t === "welcome" || message.t === "lobby") this.lobby = message;
      this.inbox.push(message);
      for (const check of this.checks) check();
    };
    socket.onclose = ({ code }) => {
      this.closed = code;
      clearInterval(this.beat);
      for (const check of this.checks) check();
    };
  }

  static async open(url: string, origin: string | null = "http://localhost:3000"): Promise<Device> {
    // Node умеет заголовки у WebSocket, а в описании для браузера их нет.
    const socket = new WebSocket(url, { headers: origin ? { origin } : {} } as unknown as string[]);
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("Сервер не пустил"));
    });
    return new Device(socket);
  }
  static async enter(url: string, message: ClientMessage): Promise<Device> {
    const device = await Device.open(url);
    await device.ok(message);
    device.welcome = await device.next("welcome");
    device.token = device.welcome.token ?? (message.t === "hello" ? message.token : "");
    device.me = device.welcome.me.id;
    return device;
  }
  static register = (url: string, name: string) => Device.enter(url, { t: "register", v: PROTOCOL, name });
  /** То же устройство подключается снова. */
  again = (url: string, now: { shown?: boolean; gap?: Gap } = {}) => Device.enter(url, { t: "hello", v: PROTOCOL, token: this.token, ...now });

  async until(ready: () => boolean, what: string, ms = 8000): Promise<void> {
    if (ready()) return;
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (!ready()) return;
        clearTimeout(timer);
        this.checks.delete(check);
        resolve();
      };
      const timer = setTimeout(() => {
        this.checks.delete(check);
        reject(new Error(`Не дождались: ${what}. Пришло: ${JSON.stringify(this.inbox).slice(0, 1500)}`));
      }, ms);
      this.checks.add(check);
    });
  }
  /** Ждёт сообщение и забирает его. */
  async next<T extends ServerMessage["t"]>(t: T, fits: (message: Message<T>) => boolean = () => true, ms?: number): Promise<Message<T>> {
    const find = () => this.inbox.findIndex((message) => message.t === t && fits(message as Message<T>));
    await this.until(() => find() >= 0, t, ms);
    return this.inbox.splice(find(), 1)[0] as Message<T>;
  }
  /** Пришло ли уже такое сообщение. */
  has = (t: ServerMessage["t"]) => this.inbox.some((message) => message.t === t);
  forget = () => void (this.inbox = []);
  /** Ждёт, пока списки станут такими. */
  async sees(ready: (lobby: Lobby) => boolean, what = "список"): Promise<Lobby> {
    await this.until(() => ready(this.lobby), what);
    return this.lobby;
  }

  raw = (text: string) => this.socket.send(text);
  async ask(message: ClientMessage): Promise<Message<"ok" | "error" | "code">> {
    const id = ++this.lastId;
    this.raw(JSON.stringify({ ...message, id }));
    const mine = (one: ServerMessage) => (one.t === "ok" || one.t === "error" || one.t === "code") && one.id === id;
    await this.until(() => this.inbox.some(mine) || this.closed !== null, `ответ на ${message.t}`);
    if (!this.inbox.some(mine)) throw new Error(`Соединение закрылось: ${this.closed}`);
    return this.inbox.splice(this.inbox.findIndex(mine), 1)[0] as Message<"ok" | "error" | "code">;
  }
  async ok(message: ClientMessage): Promise<void> {
    const reply = await this.ask(message);
    if (reply.t === "error") throw new Error(`${message.t}: ${reply.code} — ${reply.text}`);
  }
  async refused(message: ClientMessage): Promise<ErrorCode | "ok"> {
    const reply = await this.ask(message);
    return reply.t === "error" ? reply.code : "ok";
  }

  /** Уходит как положено. */
  async leave(): Promise<void> {
    this.socket.close();
    await this.until(() => this.closed !== null, "закрытие");
  }
  /** Пропадает молча, как телефон без сети: соединение открыто, но от него больше ничего не приходит. */
  vanish(): void {
    clearInterval(this.beat);
  }
}

export async function befriend(a: Device, b: Device): Promise<void> {
  await a.ok({ t: "add", name: b.lobby.me.name });
  await b.ok({ t: "add", name: a.lobby.me.name });
  await a.sees(({ friends }) => friends.some(({ id }) => id === b.me));
}

/** Начинает партию: первый играет белыми. */
export async function begin(white: Device, black: Device, options: Partial<ChallengeOptions> = {}): Promise<LiveGame> {
  await white.ok({ t: "challenge", to: black.me, time: { base: 600, inc: 0 }, color: "w", rated: true, ...options });
  const { challenges } = await black.sees((lobby) => lobby.challenges.some(({ from }) => from.id === white.me));
  await black.ok({ t: "accept", challenge: challenges.find(({ from }) => from.id === white.me)!.id });
  const { game } = await white.next("game");
  await black.next("game", (message) => message.game.id === game.id);
  return game;
}

/** Ходит по очереди и ждёт, пока каждый ход дойдёт до соперника. */
export async function play(game: string, white: Device, black: Device, line: string, from = 0): Promise<void> {
  for (const [i, uci] of line.split(" ").entries()) {
    const ply = from + i;
    const [mover, rival] = ply % 2 ? [black, white] : [white, black];
    await mover.ok({ t: "move", game, ply, uci, spent: 0 });
    await rival.next("moved", (message) => message.game === game && message.ply === ply);
    await mover.next("moved", (message) => message.game === game && message.ply === ply);
  }
}
