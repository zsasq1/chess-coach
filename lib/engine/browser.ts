import { asset } from "../site";
import { UciEngine, type EngineTransport } from "./uci";

const ENGINE_URL = asset("/engine/stockfish-19-lite-single.js");

function workerTransport(): EngineTransport {
  const worker = new Worker(ENGINE_URL);
  return {
    send: (command) => worker.postMessage(command),
    onLine: (listener) => {
      worker.onmessage = (event: MessageEvent<unknown>) => {
        String(event.data).split("\n").forEach(listener);
      };
    },
    onError: (listener) => {
      worker.onerror = (event) => listener(new Error(event.message || "Не удалось загрузить шахматный движок"));
    },
    close: () => worker.terminate(),
  };
}

let engine: UciEngine | null = null;

/** Общий движок на всю вкладку. */
export function getEngine(): UciEngine {
  engine ??= new UciEngine(workerTransport());
  return engine;
}

/** После сбоя создаём движок заново, чтобы партию можно было продолжить. */
export function resetEngine(): void {
  engine?.close();
  engine = null;
}
