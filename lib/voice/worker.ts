/** Живой голос: Supertonic 3 через ONNX Runtime. Работает в отдельном потоке, чтобы доска не тормозила. */
import type * as Ort from "onnxruntime-web/wasm";
import { VOICE_CACHE, VOICE_FILES, VOICE_SIZE, VOICES, type VoiceFile, type VoiceName } from "./files";
import { withStress, type Dictionaries } from "./stress";
import { sentences } from "./text";

export type ToWorker = { type: "start"; engine: string } | { type: "say"; id: number; text: string; voice: VoiceName } | { type: "stop" };
export type FromWorker =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready" }
  | { type: "sound"; id: number; samples: Float32Array<ArrayBuffer>; rate: number }
  | { type: "failed"; reason: string };

const RATE = 44100;
/** Один кадр модели — 512 * 6 отсчётов звука, 24 * 6 чисел. */
const FRAME = 3072;
const CHANNELS = 144;
/** Больше шагов — дольше ждать, а разборчивость та же. */
const STEPS = 5;

type Session = Ort.InferenceSession;
type Engine = { ort: typeof Ort; models: Record<"duration" | "text" | "speech" | "sound" | "stress", Session>; letters: Int32Array; voices: Float32Array; dictionaries: Dictionaries };

const scope = self as unknown as { postMessage(message: FromWorker, transfer?: Transferable[]): void; onmessage: (event: MessageEvent<ToWorker>) => void };
const pause = () => new Promise((resolve) => setTimeout(resolve));

let engine: Promise<Engine> | null = null;
let current = 0;

async function download(name: VoiceFile, onBytes: (count: number) => void): Promise<ArrayBuffer> {
  const { url, size, sha256 } = VOICE_FILES[name];
  const cache = await caches.open(VOICE_CACHE);
  const saved = await cache.match(url);
  if (saved) {
    onBytes(size);
    return saved.arrayBuffer();
  }
  const response = await fetch(url).catch(() => null);
  if (!response?.ok || !response.body) throw new Error("Голос не скачался. Проверь интернет и попробуй ещё раз");
  const bytes = new Uint8Array(size);
  let at = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error("Загрузка прервалась. Попробуй ещё раз, готовые части сохранились");
    });
    if (done) break;
    if (at + value.length > size) throw new Error("Файл голоса не прошёл проверку, поэтому он не сохранён");
    bytes.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
  if (hash !== sha256) throw new Error("Файл голоса не прошёл проверку, поэтому он не сохранён");
  await cache.put(url, new Response(bytes)).catch(() => {
    throw new Error("На устройстве не хватает места для голоса");
  });
  return bytes.buffer;
}

const unzip = async <T>(data: ArrayBuffer): Promise<T> =>
  new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).json() as Promise<T>;

async function start(path: string): Promise<Engine> {
  const ort = (await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ `${path}/ort.wasm.min.mjs`)) as typeof Ort;
  ort.env.wasm.wasmPaths = { mjs: `${path}/ort-wasm-simd-threaded.mjs`, wasm: `${path}/ort-wasm-simd-threaded.wasm` };
  // Несколько потоков браузер даёт только изолированной странице (см. public/isolate.js).
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency - 1)) : 1;

  let loaded = 0;
  const get = (name: VoiceFile) =>
    download(name, (count) => {
      loaded += count;
      scope.postMessage({ type: "progress", loaded, total: VOICE_SIZE });
    });
  // По одной: на телефоне мало памяти, чтобы держать все файлы сразу.
  const open = async (name: VoiceFile) => ort.InferenceSession.create(new Uint8Array(await get(name)), { executionProviders: ["wasm"] });
  const dictionaries: Dictionaries = {
    accents: await unzip(await get("accents")),
    yo: await unzip(await get("yo")),
    homographs: await unzip(await get("homographs")),
  };
  const letters = new Int32Array(await get("letters"));
  // Заголовок — шесть чисел по 8 байт.
  const voices = new Float32Array(await get("voices"), 48);
  const models = {
    stress: await open("stress"),
    duration: await open("duration"),
    text: await open("text"),
    sound: await open("sound"),
    speech: await open("speech"),
  };
  const ready: Engine = { ort, models, letters, voices, dictionaries };
  // Пробная фраза: после неё первая настоящая звучит быстрее, а нехватка памяти видна сразу.
  await synthesize(ready, "Да.", "M1", () => false);
  return ready;
}

const ALPHABET = ["[pad]", "[unk]", "[bos]", "[eos]", ..."'-.?`ce\u0301абвгдежзийклмнопрстуфхцчшщъыьэюяё"];
const guesses = new Map<string, number>();

/** Номер ударной буквы в незнакомом слове или -1. */
async function guess({ ort, models }: Engine, word: string): Promise<number> {
  const known = guesses.get(word);
  if (known !== undefined) return known;
  if (word.length > 50) return -1;
  const ids = [2, ...[...word].map((letter) => Math.max(1, ALPHABET.indexOf(letter))), 3];
  const row = (value: (i: number) => number) => new ort.Tensor("int64", BigInt64Array.from(ids, (_, i) => BigInt(value(i))), [1, ids.length]);
  const { logits } = await models.stress.run({ input_ids: row((i) => ids[i]), attention_mask: row(() => 1), token_type_ids: row(() => 0) });
  const scores = logits.data as Float32Array;
  let best = -1;
  let top = 0.55;
  for (let i = 0; i < word.length; i++) {
    const [no, primary, secondary] = scores.subarray((i + 1) * 3, (i + 2) * 3);
    const chance = 1 / (1 + Math.exp(no - primary) + Math.exp(secondary - primary));
    if (chance >= top) [best, top] = [i, chance];
  }
  guesses.set(word, best);
  return best;
}

async function synthesize(source: Engine, sentence: string, voice: VoiceName, cancelled: () => boolean): Promise<Float32Array<ArrayBuffer> | null> {
  const { ort, models, letters, voices, dictionaries } = source;
  const marked = await withStress(sentence.replace(/[–—]/g, "-").replace(/[«»„“”"]/g, ""), dictionaries, (word) => guess(source, word));
  const ids = [...`<ru>${marked.normalize("NFKD")}</ru>`].map((letter) => letters[letter.codePointAt(0)!] ?? -1).filter((id) => id >= 0);
  const floats = (data: Float32Array, dims: number[]) => new ort.Tensor("float32", data, dims);
  const one = (value: number) => floats(new Float32Array([value]), [1]);
  const ones = (count: number) => floats(new Float32Array(count).fill(1), [1, 1, count]);
  const slot = VOICES.indexOf(voice);
  const style_ttl = floats(voices.slice(slot * 12800, (slot + 1) * 12800), [1, 50, 256]);
  const style_dp = floats(voices.slice(128000 + slot * 128, 128000 + (slot + 1) * 128), [1, 8, 16]);
  const text_ids = new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]);
  const text_mask = ones(ids.length);

  const seconds = Number((await models.duration.run({ text_ids, style_dp, text_mask })).duration.data[0]);
  const { text_emb } = await models.text.run({ text_ids, style_ttl, text_mask });
  const samples = Math.floor(seconds * RATE);
  const frames = Math.ceil(samples / FRAME);
  const latent_mask = ones(frames);
  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  let latent: Ort.Tensor = floats(Float32Array.from({ length: CHANNELS * frames }, normal), [1, CHANNELS, frames]);
  for (let step = 0; step < STEPS; step++) {
    // Пауза даёт дойти сообщению «стоп».
    await pause();
    if (cancelled()) return null;
    ({ denoised_latent: latent } = await models.speech.run({
      noisy_latent: latent, text_emb, style_ttl, latent_mask, text_mask, current_step: one(step), total_step: one(STEPS),
    }));
  }
  const sound = new Float32Array((await models.sound.run({ latent })).wav_tts.data as Float32Array).slice(0, samples);
  // Плавное окончание, чтобы не было щелчка.
  const fade = Math.min(sound.length, RATE / 50);
  for (let i = 0; i < fade; i++) sound[sound.length - 1 - i] *= i / fade;
  return sound;
}

async function say(id: number, text: string, voice: VoiceName): Promise<void> {
  const source = await engine!;
  for (const sentence of sentences(text)) {
    const samples = id === current ? await synthesize(source, sentence, voice, () => id !== current) : null;
    if (!samples) return;
    scope.postMessage({ type: "sound", id, samples, rate: RATE }, [samples.buffer]);
  }
}

/** Фразы идут по очереди: два расчёта сразу модель не ведёт. */
let queue: Promise<unknown> = Promise.resolve();
const failed = (error: unknown) => {
  console.error(error);
  scope.postMessage({ type: "failed", reason: error instanceof Error && /[а-я]/i.test(error.message) ? error.message : "Живой голос не запустился на этом устройстве" });
};

scope.onmessage = ({ data }) => {
  if (data.type === "start") {
    engine = start(data.engine);
    queue = engine.then(() => scope.postMessage({ type: "ready" }), failed);
  } else if (data.type === "say") {
    current = data.id;
    queue = queue.then(() => say(data.id, data.text, data.voice)).catch(failed);
  } else {
    current = 0;
  }
};
