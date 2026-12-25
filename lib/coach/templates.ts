import { CLASS_LABEL, type MoveClass } from "../engine/classify";
import type { TurnFacts } from "./facts";

/**
 * Перед фразой на экране уже стоит название значка («Отличный ход.»), поэтому она его не пересказывает, а добавляет своё.
 * Голос название не читает: фраза должна быть понятна и без него.
 */
export const PRAISE: Record<MoveClass, string[]> = {
  brilliant: ["Вот это да!", "Такое запоминается надолго."],
  great: ["Это было единственное сильное решение.", "Остальное было заметно слабее."],
  tricky: ["Ого! Такое с первого взгляда не видно.", "Глубокая идея!"],
  best: ["Так и надо!", "Точно в цель!", "Да, именно так!"],
  excellent: ["Так держать!", "Мне нравится!", "Молодец!"],
  good: ["Играем дальше.", "Продолжай в том же духе.", "Мне есть над чем подумать."],
  book: ["Так играют и чемпионы.", "Начало знакомое, молодец.", "Проверено временем."],
  forced: ["Тут всё понятно.", "Идём дальше."],
  inaccuracy: ["Ничего страшного.", "Бывает, идём дальше."],
  mistake: ["Подожди, не спеши.", "Давай посмотрим ещё раз."],
  miss: ["Остановись на секунду.", "Не спеши, присмотрись."],
  blunder: ["Ой, осторожно!", "Стоп, это поправимо."],
};

/** Ход хороший, а положение тяжёлое. Говорится вместо похвалы и один раз, пока положение не выправится. */
export const HARD_WORDS = ["Позиция трудная, но борьба не окончена.", "Положение непростое, но сдаваться рано."];

/** Одинаковая позиция даёт одинаковую фразу, а разные чередуются. */
function pick(options: string[], seed: string): string {
  let hash = 7;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

/** Столько знаков вместе с названием значка входит в облачко на телефоне без прокрутки. */
export const ROOM = 112;

/** Реплика тренера без ИИ. Если всё не помещается, остаётся самое важное, а порядок не меняется. hello — с чего начать. */
export function templateComment({ player, coach, paused, hard, board }: TurnFacts, hello?: string | null): string {
  /** rank 0 — без этого нельзя; чем больше число, тем раньше фраза уходит. */
  const parts: { text: string; rank: number }[] = [];
  const add = (text: string | null | undefined, rank: number) => text && parts.push({ text, rank });
  add(hello, 0);
  if (player) {
    add(pick(hard ? HARD_WORDS : PRAISE[player.cls], board), hard ? 0 : 3);
    const [note, more] = player.notes;
    if (player.better) add(`Сильнее было: ${player.better}.`, 1);
    else add(note, paused ? 0 : 1);
    if (paused && !player.better) add(more, 1);
  }
  // Об ответе на ошибку уже сказано в объяснении, почему ход плохой.
  if (coach && !paused) {
    add(`${player ? "Мой ответ" : "Мой ход"}: ${coach.move}.`, 0);
    add(coach.threat ?? coach.notes[0], coach.threat ? 0 : 2);
  }
  let room = ROOM - (player ? CLASS_LABEL[player.cls].length : 0);
  const kept = parts.toSorted((a, b) => a.rank - b.rank).filter(({ text, rank }) => {
    const fits = rank === 0 || text.length < room;
    if (fits) room -= text.length + 1;
    return fits;
  });
  return parts.filter((part) => kept.includes(part)).map(({ text }) => text).join(" ");
}

/** Ход вернули, и прошлая реплика больше не про эту позицию. Если это была ошибка, напоминаем, в чём она. */
export function takeBackComment(mistake: { move: string; note?: string } | null): string {
  if (!mistake) return "Ход вернули. Попробуй другую идею.";
  if (!mistake.note) return "Ход вернули. Подумай ещё раз, спешить некуда.";
  return `Ход вернули, спешить некуда. Почему не «${mistake.move}»? ${mistake.note}`;
}

export type GameOutcome = "win" | "loss" | "draw";

export function outcomeComment(outcome: GameOutcome, reason: string): string {
  if (outcome === "win") return `${reason} Поздравляю, это твоя победа! Давай посмотрим, что получилось лучше всего.`;
  if (outcome === "loss") return `${reason} В этот раз победа за мной, но партия была полезной. Посмотрим ключевые моменты?`;
  return `${reason} Ничья. Давай разберём, где можно было сыграть на победу.`;
}
