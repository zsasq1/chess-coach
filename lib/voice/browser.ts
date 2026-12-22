/** Голос, встроенный в браузер. Работает сразу, но звучит просто. */
const synth = (): SpeechSynthesis | null =>
  typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;

function russianVoice(): SpeechSynthesisVoice | undefined {
  const voices = synth()?.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith("ru")) ?? [];
  return voices.find((voice) => /premium|enhanced|milena|google/i.test(voice.name)) ?? voices[0];
}

export function speakInBrowser(text: string): void {
  const engine = synth();
  if (!engine) return;
  engine.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ru-RU";
  const voice = russianVoice();
  if (voice) utterance.voice = voice;
  engine.speak(utterance);
}

export const stopInBrowser = (): void => synth()?.cancel();

/** Safari разрешает голос только после нажатия: вызываем из обработчика кнопки. */
export function unlockInBrowser(): void {
  const engine = synth();
  if (!engine || engine.speaking) return;
  const silent = new SpeechSynthesisUtterance(" ");
  silent.volume = 0;
  engine.speak(silent);
}
