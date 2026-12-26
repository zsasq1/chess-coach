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
