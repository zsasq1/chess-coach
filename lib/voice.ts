const FILES: Record<string, string> = { a: "а", b: "бэ", c: "цэ", d: "дэ", e: "е", f: "эф", g: "жэ", h: "аш" };
const RANKS = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь"];

/** «конь f3» → «конь эф три»: иначе голос читает поля по-английски. */
export function speakable(text: string): string {
  return text.replace(/\b([a-h])([1-8])\b/g, (_, file: string, rank: string) => `${FILES[file]} ${RANKS[Number(rank)]}`);
}

const synth = (): SpeechSynthesis | null =>
  typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

function russianVoice(): SpeechSynthesisVoice | undefined {
  const voices = synth()?.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith("ru")) ?? [];
  return voices.find((voice) => /premium|enhanced|milena|google/i.test(voice.name)) ?? voices[0];
}

export function speak(text: string): void {
  const engine = synth();
  if (!engine) return;
  engine.cancel();
  const utterance = new SpeechSynthesisUtterance(speakable(text));
  utterance.lang = "ru-RU";
  const voice = russianVoice();
  if (voice) utterance.voice = voice;
  engine.speak(utterance);
}

export const stopSpeaking = (): void => synth()?.cancel();

/** Safari разрешает голос только после нажатия: вызываем из обработчика кнопки. */
export function unlockVoice(): void {
  const engine = synth();
  if (!engine || engine.speaking) return;
  const silent = new SpeechSynthesisUtterance(" ");
  silent.volume = 0;
  engine.speak(silent);
}
