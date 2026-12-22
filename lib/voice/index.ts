import { speakInBrowser, stopInBrowser, unlockInBrowser } from "./browser";
import { useVoice } from "./neural";
import { speakable } from "./text";

let turn = 0;

/** Говорит живым голосом, если он скачан, иначе голосом браузера. */
export function speak(text: string): void {
  stopSpeaking();
  const mine = turn;
  const words = speakable(text);
  // Сразу после открытия страницы ещё не известно, какой голос выбран.
  void useVoice.getState().load().then(() => {
    if (mine === turn && !useVoice.getState().say(words)) speakInBrowser(words);
  });
}

export function stopSpeaking(): void {
  turn++;
  stopInBrowser();
  useVoice.getState().stop();
}

/** Браузеры разрешают звук только после нажатия: вызываем из обработчика кнопки. */
export function unlockVoice(): void {
  if (!useVoice.getState().unlock()) unlockInBrowser();
}
