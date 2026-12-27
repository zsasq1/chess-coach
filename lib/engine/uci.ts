import type { Score } from "./score";

export type EngineLine = Score & { depth: number; pv: string[] };
export type Analysis = { fen: string; best: string | null; lines: EngineLine[] };

export type SearchOptions = {
  multiPv?: number;
  depth?: number;
  /** Ограничение по времени в миллисекундах. */
  movetime?: number;
  /** Ограничение по числу позиций. Вместе с fresh ответ одинаков на любом устройстве: по времени быстрый телефон успел бы больше. */
  nodes?: number;
  /** Забыть прошлые поиски: они тоже влияют на ответ. */
  fresh?: boolean;
  /** Неспешная работа: ждёт, пока нет другой, а начатая уступает место и потом делается заново. */
  background?: boolean;
  /** Ограничить силу игры (1320…3190). */
  elo?: number;
  signal?: AbortSignal;
};

export interface EngineTransport {
  send(command: string): void;
  onLine(listener: (line: string) => void): void;
  onError(listener: (error: Error) => void): void;
  close(): void;
}

type Job = {
  fen: string;
  options: SearchOptions;
  lines: Map<number, EngineLine>;
  /** Уступил место на полпути. */
  yielded?: boolean;
  resolve: (analysis: Analysis) => void;
  reject: (error: Error) => void;
};

export class AbortedError extends Error {
  name = "AbortError";
}

export function parseInfo(line: string): (EngineLine & { index: number }) | null {
  if (!line.startsWith("info ") || !line.includes(" pv ") || /\b(lower|upper)bound\b/.test(line)) return null;
  const depth = /\bdepth (\d+)/.exec(line);
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
  if (!depth || !score) return null;
  const value = Number(score[2]);
  return {
    index: Number(/\bmultipv (\d+)/.exec(line)?.[1] ?? 1),
    depth: Number(depth[1]),
    cp: score[1] === "cp" ? value : null,
    mate: score[1] === "mate" ? value : null,
    pv: line.slice(line.indexOf(" pv ") + 4).trim().split(/\s+/),
  };
}

/** Сколько секунд движок может молчать. Сначала ещё качается его файл, поэтому первого слова ждём дольше. */
const PATIENCE = { first: 40, later: 10 };

/** Один движок, одна очередь: запросы выполняются по порядку, устаревшие можно отменить. */
export class UciEngine {
  private queue: Job[] = [];
  private current: Job | null = null;
  private failure: Error | null = null;
  private options = new Map<string, string>();
  private heard = false;
  private silence = 0;
  private watch: ReturnType<typeof setInterval> | undefined;

  constructor(private transport: EngineTransport) {
    transport.onLine((line) => this.handle(line));
    transport.onError((error) => this.fail(error));
    transport.send("uci");
    this.setOption("Hash", "16");
  }

  analyse(fen: string, options: SearchOptions = {}): Promise<Analysis> {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure);
      if (options.signal?.aborted) return reject(new AbortedError("Анализ отменён"));
      const job: Job = { fen, options, lines: new Map(), resolve, reject };
      options.signal?.addEventListener("abort", () => this.abort(job), { once: true });
      this.enqueue(job);
      if (!options.background && this.current?.options.background && !this.current.yielded) {
        this.current.yielded = true;
        this.transport.send("stop");
      }
      this.next();
    });
  }

  /** Обычная работа встаёт впереди неспешной, уступившая — первой среди неспешных. */
  private enqueue(job: Job): void {
    const later = job.options.background && !job.yielded ? -1 : this.queue.findIndex(({ options }) => options.background);
    this.queue.splice(later === -1 ? this.queue.length : later, 0, job);
  }

  close(): void {
    this.fail(new AbortedError("Движок остановлен"));
    this.transport.close();
  }

  private setOption(name: string, value: string): void {
    if (this.options.get(name) === value) return;
    this.options.set(name, value);
    this.transport.send(`setoption name ${name} value ${value}`);
  }

  private abort(job: Job): void {
    if (this.current === job) {
      job.yielded = false;
      this.transport.send("stop");
    } else {
      const index = this.queue.indexOf(job);
      if (index === -1) return;
      this.queue.splice(index, 1);
    }
    job.reject(new AbortedError("Анализ отменён"));
  }

  private next(): void {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return this.rest();
    this.current = job;
    const { multiPv = 1, depth, movetime, nodes, elo, fresh } = job.options;
    if (fresh) this.transport.send("ucinewgame");
    this.setOption("MultiPV", String(multiPv));
    this.setOption("UCI_LimitStrength", elo ? "true" : "false");
    if (elo) this.setOption("UCI_Elo", String(elo));
    this.transport.send(`position fen ${job.fen}`);
    const limits = [depth && `depth ${depth}`, movetime && `movetime ${movetime}`, nodes && `nodes ${nodes}`].filter(Boolean).join(" ");
    this.transport.send(`go ${limits || "depth 12"}`);
    this.silence = 0;
    this.watch ??= setInterval(() => this.tick(), 1000);
  }

  /** Сбой внутри движка снаружи не виден: он просто молчит. Считаем тики, а не часы: пока телефон спит, время не идёт. */
  private tick(): void {
    if (++this.silence >= (this.heard ? PATIENCE.later : PATIENCE.first)) this.fail(new Error("Шахматный движок не отвечает"));
  }

  private rest(): void {
    clearInterval(this.watch);
    this.watch = undefined;
  }

  private handle(line: string): void {
    this.heard = true;
    this.silence = 0;
    const job = this.current;
    if (!job) return;
    if (line.startsWith("bestmove")) {
      const best = line.split(/\s+/)[1];
      this.current = null;
      if (job.yielded) {
        this.enqueue(job);
        job.yielded = false;
        job.lines.clear();
      } else {
        job.resolve({
          fen: job.fen,
          best: best && best !== "(none)" ? best : null,
          lines: [...job.lines.entries()].sort(([a], [b]) => a - b).map(([, value]) => value),
        });
      }
      this.next();
      return;
    }
    const info = parseInfo(line);
    if (info) {
      const { index, ...rest } = info;
      job.lines.set(index, rest);
    }
  }

  private fail(error: Error): void {
    this.failure = error;
    this.rest();
    this.current?.reject(error);
    this.queue.forEach((job) => job.reject(error));
    this.current = null;
    this.queue = [];
  }
}
