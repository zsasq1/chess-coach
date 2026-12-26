import { createRequire } from "node:module";
import path from "node:path";
import { UciEngine } from "../lib/engine/uci";

type Raw = { listener: (line: string) => void; processCommand(command: string): void; terminate(): void };

/** Тот же файл движка, что и в браузере, но для тестов и скриптов. */
export async function nodeEngine(): Promise<UciEngine> {
  const file = path.resolve(process.cwd(), "public/engine/stockfish-19-lite-single.js");
  const load = createRequire(path.join(process.cwd(), "package.json"))(file) as () => Raw | Promise<Raw>;
  const raw = await load();
  return new UciEngine({
    send: (command) => raw.processCommand(command),
    onLine: (listener) => {
      // Как в браузере: ответ приходит отдельной задачей, и новая команда не попадает внутрь ещё не законченного поиска.
      raw.listener = (line) => void setImmediate(() => String(line).split("\n").forEach(listener));
    },
    onError: () => {},
    close: () => raw.terminate(),
  });
}
