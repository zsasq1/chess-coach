import { create } from "zustand";
import { erase, read, write } from "../local/store";
import { asset, STATIC } from "../site";
import { VOICE_CACHE, VOICE_FILES, type VoiceName } from "./files";
import type { FromWorker, ToWorker } from "./worker";

const KEY = "voice";
/** Сколько раз подряд голос начинал запускаться и не закончил: так видно, что вкладке не хватает памяти. */
const TRIES = "voice-tries";
/** Страница перезагрузилась, чтобы включить несколько потоков, и установку надо продолжить. */
const RESUME = "voice-install";

type VoiceState = {
  /** Какой живой голос выбран на этом устройстве; null — говорит браузер. */
  voice: VoiceName | null;
  /** Доля скачанного, пока идёт установка. */
  progress: number | null;
  error: string | null;
  load(): Promise<void>;
  install(): Promise<void>;
  choose(voice: VoiceName): Promise<void>;
  remove(): Promise<void>;
  /** false — живого голоса нет, пусть скажет браузер. */
  say(text: string): boolean;
  stop(): void;
  unlock(): boolean;
};

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let audio: AudioContext | null = null;
let playing: AudioBufferSourceNode[] = [];
let playUntil = 0;
/** Куски речи включаются строго по очереди. */
let order: Promise<void> = Promise.resolve();
let phrase = 0;
let loading: Promise<void> | null = null;

const tell = (message: ToWorker) => worker?.postMessage(message);
/** Браузер может стереть файлы сам. Тогда не качаем их молча заново: у игрока может быть мобильный интернет. */
async function downloaded(): Promise<boolean> {
  const saved = await caches.open(VOICE_CACHE).then((cache) => cache.keys()).catch(() => []);
  return saved.length >= Object.keys(VOICE_FILES).length;
}

const tries = () => Number(localStorage.getItem(TRIES) ?? 0);

function silence(): void {
  phrase++;
  for (const source of playing) source.stop();
  playing = [];
  playUntil = 0;
  tell({ type: "stop" });
}

const audible = () => audio?.state === "running";
const resume = () => audio?.resume().catch(() => undefined);

async function play(id: number, samples: Float32Array<ArrayBuffer>, rate: number): Promise<void> {
  // Safari иногда сам приостанавливает звук. До первого нажатия возобновить нельзя, и старую фразу говорить незачем.
  if (!audible()) await Promise.race([resume(), new Promise((resolve) => setTimeout(resolve, 300))]);
  if (!audio || !audible() || id !== phrase) return;
  const buffer = audio.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  const at = Math.max(audio.currentTime, playUntil);
  source.start(at);
  playUntil = at + buffer.duration + 0.12;
  playing.push(source);
  source.onended = () => (playing = playing.filter((other) => other !== source));
}

function shutDown(): void {
  silence();
  worker?.terminate();
  worker = ready = null;
}

export const useVoice = create<VoiceState>((set, get) => {
  /** Загружает модель в память; первый раз — скачивает. */
  function start(): Promise<void> {
    ready ??= new Promise<void>((resolve, reject) => {
      localStorage.setItem(TRIES, String(tries() + 1));
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === "progress") {
          if (get().progress !== null) set({ progress: data.loaded / data.total });
        } else if (data.type === "sound") {
          order = order.then(() => play(data.id, data.samples, data.rate));
        } else {
          localStorage.removeItem(TRIES);
          if (data.type === "ready") return resolve();
          shutDown();
          set({ error: data.reason });
          reject(new Error(data.reason));
        }
      };
      worker.onerror = () => {
        shutDown();
        const reason = "Живой голос не запустился на этом устройстве";
        set({ error: reason });
        reject(new Error(reason));
      };
      tell({ type: "start", engine: new URL(asset("/voice"), location.href).href });
    });
    return ready;
  }

  return {
    voice: null,
    progress: null,
    error: null,
    load: () =>
      (loading ??= (async () => {
        const voice = await read<VoiceName>("values", KEY).catch(() => undefined);
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(RESUME)) {
          sessionStorage.removeItem(RESUME);
          void get().install();
        } else if (voice && tries() >= 3) {
          localStorage.removeItem(TRIES);
          await erase("values", KEY).catch(() => undefined);
          set({ error: "Живой голос несколько раз не смог запуститься, поэтому говорит голос браузера" });
        } else if (voice && !(await downloaded())) {
          await erase("values", KEY).catch(() => undefined);
          set({ error: "Браузер стёр скачанный голос. Его можно скачать ещё раз" });
        } else if (voice) {
          set({ voice });
        }
      })()),
    async install() {
      if (get().progress !== null) return;
      set({ progress: 0, error: null });
      if (await isolate()) return;
      try {
        await start();
        await write("values", "M1" satisfies VoiceName, KEY);
        set({ voice: "M1" });
      } catch {
        set({ error: get().error ?? "Браузер не дал сохранить голос" });
      }
      set({ progress: null });
    },
    async choose(voice) {
      set({ voice });
      await write("values", voice, KEY).catch(() => undefined);
    },
    async remove() {
      shutDown();
      set({ voice: null, error: null });
      await erase("values", KEY).catch(() => undefined);
      await caches.delete(VOICE_CACHE).catch(() => false);
      const registration = STATIC && (await navigator.serviceWorker?.getRegistration());
      if (registration) await registration.unregister();
    },
    say(text) {
      const { voice, error } = get();
      if (!voice || error) return false;
      silence();
      const id = phrase;
      start().then(
        () => id === phrase && tell({ type: "say", id, text, voice }),
        () => undefined,
      );
      return true;
    },
    stop: () => silence(),
    unlock() {
      const { voice, error } = get();
      if (!audio) {
        audio = new AudioContext();
        audio.onstatechange = () => {
          if (playing.length && !audible()) void resume();
        };
      }
      if (!audible()) void resume();
      if (!voice || error) return false;
      // Иначе на iPhone голос молчит, когда включён беззвучный режим.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "playback";
      // Пока игрок обдумывает первый ход, модель успеет загрузиться.
      start().catch(() => undefined);
      return true;
    },
  };
});

/**
 * Несколько потоков (голос втрое быстрее) браузер даёт только странице с особыми заголовками.
 * GitHub Pages их не отправляет, поэтому их добавляет public/isolate.js. true — страница сейчас перезагрузится.
 */
async function isolate(): Promise<boolean> {
  if (!STATIC || crossOriginIsolated || !("serviceWorker" in navigator)) return false;
  const already = navigator.serviceWorker.controller;
  try {
    await navigator.serviceWorker.register(asset("/isolate.js"));
    await navigator.serviceWorker.ready;
  } catch {
    return false;
  }
  // Перезагрузка уже была и не помогла: голос будет работать в одном потоке.
  if (already) return false;
  sessionStorage.setItem(RESUME, "1");
  location.reload();
  return true;
}
