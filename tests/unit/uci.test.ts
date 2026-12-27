import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UciEngine } from "@/lib/engine/uci";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function silentEngine() {
  let say = (line: string): void => void line;
  const engine = new UciEngine({ send: () => {}, onLine: (listener) => void (say = listener), onError: () => {}, close: () => {} });
  return { engine, say: (line: string) => say(line) };
}
const settle = async (work: Promise<unknown>) => {
  const seen = { state: "ждём" };
  work.then(() => (seen.state = "готово"), (error: Error) => (seen.state = error.message));
  return seen;
};

it("файл движка не скачался: ждём сорок секунд и сообщаем, а не молчим вечно", async () => {
  const { engine } = silentEngine();
  const seen = await settle(engine.analyse("8/8/8/8/8/8/8/8 w - - 0 1"));
  await vi.advanceTimersByTimeAsync(39_000);
  expect(seen.state).toBe("ждём");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(seen.state).toContain("не отвечает");
  await expect(engine.analyse("8/8/8/8/8/8/8/8 w - - 0 1")).rejects.toThrow("не отвечает");
});

it("движок замолчал посреди партии: десять секунд, а каждое его слово продлевает ожидание", async () => {
  const { engine, say } = silentEngine();
  const seen = await settle(engine.analyse("8/8/8/8/8/8/8/8 w - - 0 1"));
  say("uciok");
  await vi.advanceTimersByTimeAsync(8_000);
  say("info depth 5 score cp 10 pv e2e4");
  await vi.advanceTimersByTimeAsync(8_000);
  expect(seen.state).toBe("ждём");
  await vi.advanceTimersByTimeAsync(3_000);
  expect(seen.state).toContain("не отвечает");
});

it("без работы движок может молчать сколько угодно", async () => {
  const { engine, say } = silentEngine();
  const first = await settle(engine.analyse("8/8/8/8/8/8/8/8 w - - 0 1"));
  say("bestmove e2e4");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(first.state).toBe("готово");
  expect(vi.getTimerCount()).toBe(0);
});

/** Движок, которому можно ответить самому: видно, какие команды он получил. */
function scripted() {
  const commands: string[] = [];
  let say = (line: string): void => void line;
  const engine = new UciEngine({ send: (command) => void commands.push(command), onLine: (listener) => void (say = listener), onError: () => {}, close: () => {} });
  const fen = (name: string) => `${name} w - - 0 1`;
  const look = (name: string, options = {}, log: string[] = []) => {
    const work = engine.analyse(fen(name), options);
    work.then(({ best }) => log.push(`${name} ${best}`), (error: Error) => log.push(`${name} ${error.message}`));
    return work;
  };
  return { engine, look, say: (line: string) => say(line), take: () => commands.splice(0).filter((command) => !/^(uci$|setoption)/.test(command)) };
}

it("неспешная работа уступает любой другой, а потом делается заново", async () => {
  const { look, say, take } = scripted();
  const log: string[] = [];
  void look("фон1", { background: true }, log);
  void look("фон2", { background: true }, log);
  expect(take()).toEqual(["position fen фон1 w - - 0 1", "go depth 12"]);
  say("info depth 3 score cp 10 pv a2a3");
  void look("ход", {}, log);
  void look("ответ", {}, log);
  expect(take(), "останавливаем один раз").toEqual(["stop"]);
  // Недосмотренное не считается ответом.
  say("bestmove a2a3");
  expect(take()).toEqual(["position fen ход w - - 0 1", "go depth 12"]);
  say("bestmove e2e4");
  say("bestmove d2d4");
  expect(take()).toEqual(["position fen ответ w - - 0 1", "go depth 12", "position fen фон1 w - - 0 1", "go depth 12"]);
  say("info depth 9 score cp 50 pv c2c4");
  say("bestmove c2c4");
  say("bestmove g1f3");
  await vi.advanceTimersByTimeAsync(0);
  expect(log).toEqual(["ход e2e4", "ответ d2d4", "фон1 c2c4", "фон2 g1f3"]);
});

it("уступившую работу можно отменить, и второй раз она не начнётся", async () => {
  const { look, say, take } = scripted();
  const log: string[] = [];
  const stop = new AbortController();
  void look("фон", { background: true, signal: stop.signal }, log);
  void look("ход", {}, log);
  stop.abort();
  take();
  say("bestmove a2a3");
  say("bestmove e2e4");
  await vi.advanceTimersByTimeAsync(0);
  expect(take()).toEqual(["position fen ход w - - 0 1", "go depth 12"]);
  expect(log).toEqual(["фон Анализ отменён", "ход e2e4"]);
  expect(vi.getTimerCount()).toBe(0);
});

it("одинаковый поиск на любом устройстве: чистая память и предел в позициях", () => {
  const { look, take } = scripted();
  void look("ход", { depth: 13, nodes: 5000, fresh: true }).catch(() => undefined);
  expect(take()).toEqual(["ucinewgame", "position fen ход w - - 0 1", "go depth 13 nodes 5000"]);
});
