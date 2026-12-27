import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { Chess } from "chess.js";
import { CLAIM_AFTER_MS, FIRST_MOVE_MS, type Challenge, type ClientMessage, type Clocks, type Color, type GameOver, type LiveGame, type Request, type ServerMessage } from "@/lib/friends/protocol";

export const ME = { id: "me", name: "Anton", rating: 800 };
export const FRIEND = { id: "friend", name: "KnightRun", rating: 812 };
const other = (color: Color): Color => (color === "w" ? "b" : "w");

/** Сервер игр прямо в тесте: одна партия, ходы и часы настоящие, а за друга ходит тест. */
export class FakeTable {
  game: LiveGame | null = null;
  challenges: Challenge[] = [];
  log: ClientMessage[] = [];
  /** Не отвечать: сообщения копятся в log. */
  silent = false;
  /** Новые соединения сразу рвутся. */
  down = false;
  /** Соединений бывает два: сайт меняет прежнее на новое без обрыва. */
  private sockets = new Set<WebSocketRoute>();
  /** Чья просьба выполняется: ответ на неё получает только он. */
  private asker: WebSocketRoute | null = null;
  private at = Date.now();
  private games = 0;

  constructor(readonly me: Color = "w") {}

  /** Подменяет сервер на странице. Ник на этом устройстве уже выбран. */
  async attach(page: Page): Promise<void> {
    await page.addInitScript(() => {
      localStorage.setItem("friends-token", "test-token");
      Object.assign(window, { FRIENDS_URL: "wss://friends.test/" });
    });
    await page.routeWebSocket("wss://friends.test/", (socket) => {
      if (this.down) return void socket.close();
      socket.onClose(() => {
        this.sockets.delete(socket);
        void socket.close();
      });
      socket.onMessage((data) => {
        if (data === "ping") return this.silent ? undefined : socket.send("pong");
        this.asker = socket;
        this.answer(JSON.parse(data as string) as Request);
        this.asker = null;
      });
    });
  }

  start(patch: Partial<LiveGame> = {}): LiveGame {
    const [white, black] = this.me === "w" ? [ME, FRIEND] : [FRIEND, ME];
    const moves = patch.moves ?? [];
    const base = (patch.time?.base ?? 600) * 1000;
    this.at = Date.now();
    this.game = {
      id: `friend-${++this.games}`, white, black, time: { base: 600, inc: 0 }, rated: true, moves,
      clocks: { w: base, b: base, running: moves.length < 2 ? null : moves.length % 2 ? "b" : "w" },
      firstMove: moves.length < 2 ? FIRST_MOVE_MS : null, draw: null, away: { w: null, b: null }, startedAt: Date.now(), over: null, ...patch,
    };
    return this.game;
  }

  say(message: ServerMessage): void {
    // Без просьбы, прямо из теста, сообщение получают все.
    const personal = ["welcome", "ok", "error", "archive"].includes(message.t) && this.asker;
    for (const socket of personal ? [personal] : this.sockets) socket.send(JSON.stringify(message));
  }
  welcome(): void {
    this.say({ t: "welcome", ...this.lobby(), game: this.now() });
  }
  lists(...challenges: Challenge[]): void {
    this.challenges = challenges;
    this.say({ t: "lobby", ...this.lobby() });
  }
  /** Ход друга или принятый мой. */
  move(uci: string, spent?: number): void {
    const game = this.game!;
    const ply = game.moves.length;
    const side: Color = ply % 2 ? "b" : "w";
    const clocks: Clocks = { ...this.now()!.clocks };
    if (spent !== undefined && game.clocks.running) clocks[side] = game.clocks[side] - spent;
    if (game.clocks.running) clocks[side] += game.time.inc * 1000;
    game.moves = [...game.moves, uci];
    game.firstMove = ply < 1 ? FIRST_MOVE_MS : null;
    game.clocks = { ...clocks, running: ply < 1 ? null : other(side) };
    if (game.draw === other(side)) game.draw = null;
    this.at = Date.now();
    this.say({ t: "moved", game: game.id, ply, uci, clocks: game.clocks, firstMove: game.firstMove });
    const chess = new Chess();
    game.moves.forEach((one) => chess.move(one));
    if (chess.isCheckmate()) this.end(side, "mate");
    else if (chess.isDraw()) this.end(null, "stalemate");
  }
  draw(draw: Color | null): void {
    this.game!.draw = draw;
    this.say({ t: "draw", game: this.game!.id, draw });
  }
  /** Друга нет на связи уже столько мс, и в свою очередь его часы стоят. null — вернулся. */
  away(ms: number | null): void {
    const game = this.game!;
    const turn: Color | null = game.moves.length < 2 ? null : game.moves.length % 2 ? "b" : "w";
    game.clocks = { ...this.now()!.clocks, running: ms !== null && turn === other(this.me) ? null : turn };
    this.at = Date.now();
    game.away = { w: null, b: null, [other(this.me)]: ms };
    this.say({ t: "away", game: game.id, away: game.away, clocks: game.clocks });
  }
  end(winner: Color | null, reason: GameOver["reason"]): void {
    const game = this.game!;
    const { clocks } = this.now()!;
    const change = (side: Color, before: number) => ({ before, after: before + (winner === null ? 0 : winner === side ? 20 : -20) });
    const ratings = game.rated && reason !== "aborted" ? { w: change("w", game.white.rating), b: change("b", game.black.rating) } : null;
    game.over = { winner, reason, ratings, at: Date.now() };
    game.clocks = { ...clocks, running: null };
    this.say({ t: "over", game: game.id, over: game.over, clocks: game.clocks });
  }
  invite(from: "me" | "friend"): Challenge {
    const [a, b] = from === "me" ? [ME, FRIEND] : [FRIEND, ME];
    return { id: `rematch-${from}`, from: a, to: b, at: Date.now(), rematchOf: this.game!.id, time: this.game!.time, rated: true, color: "w" };
  }
  /** Связь оборвалась. */
  async cut(): Promise<void> {
    this.down = true;
    await Promise.all([...this.sockets].map((socket) => socket.close()));
    this.sockets.clear();
  }
  sent<T extends ClientMessage["t"]>(t: T): Extract<ClientMessage, { t: T }>[] {
    return this.log.filter((message): message is Extract<ClientMessage, { t: T }> => message.t === t);
  }

  private lobby() {
    return { me: { ...ME, games: 4 }, friends: [], requests: [], sent: [], challenges: this.challenges };
  }
  private now(): LiveGame | null {
    if (!this.game) return null;
    const { clocks } = this.game;
    const gone = Date.now() - this.at;
    return { ...this.game, clocks: clocks.running ? { ...clocks, [clocks.running]: Math.max(0, clocks[clocks.running] - gone) } : clocks };
  }
  private answer({ id, ...message }: Request): void {
    this.log.push(message as ClientMessage);
    if (message.t === "hello") this.sockets.add(this.asker!);
    if (this.silent) return;
    if (message.t === "hello") this.welcome();
    else if (message.t === "archive") this.say({ t: "archive", games: [], more: false });
    else if (message.t === "move") this.move(message.uci, message.spent);
    else if (message.t === "resign") this.end(this.game!.firstMove === null ? other(this.me) : null, this.game!.firstMove === null ? "resign" : "aborted");
    else if (message.t === "claim") {
      if ((this.game!.away[other(this.me)] ?? 0) < CLAIM_AFTER_MS) return this.say({ t: "error", id, code: "bad", text: "Друг уже вернулся" });
      this.end(this.me, "left");
    } else if (message.t === "draw") {
      if (message.yes && this.game!.draw === other(this.me)) this.end(null, "agreed");
      else this.draw(message.yes ? this.me : null);
    } else if (message.t === "rematch") this.lists(this.invite("me"));
    else if (message.t === "decline") this.lists();
    this.say({ t: "ok", id });
  }
}

/** Открывает страницу с партией. */
export async function openTable(page: Page, patch: Partial<LiveGame> = {}, me: Color = "w"): Promise<FakeTable> {
  const table = new FakeTable(me);
  table.start(patch);
  await table.attach(page);
  await page.goto("./friends/");
  await expect(page.getByTestId("board")).toBeVisible();
  return table;
}
