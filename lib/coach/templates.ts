import type { MoveClass } from "../engine/classify";
import type { TurnFacts } from "./facts";

/** Перед фразой на экране уже стоит название значка («Отличный ход.»), поэтому сами фразы его не повторяют. */
export const PRAISE: Record<MoveClass, string[]> = {
  brilliant: ["Вот это да!", "Великолепно! Такие ходы запоминаются."],
  great: ["Замечательно! Это был единственный сильный ход.", "Очень точно! Другие ходы были заметно слабее."],
  tricky: ["Ого, этот ход непросто найти!", "Глубоко! С первого взгляда его не видно."],
  best: ["Отлично, так и надо!", "Точно в цель!", "Превосходно, сильнее не сыграть.", "Да, именно так!"],
  excellent: ["Здорово сыграно!", "Очень хорошо!", "Так держать!"],
  good: ["Всё в порядке.", "Неплохо, продолжай.", "Нормальный, крепкий ход."],
  book: ["Всё по теории.", "Это известный дебют, молодец.", "Так играют и мастера."],
  forced: ["Других ходов и не было.", "Выбирать тут было не из чего."],
  inaccuracy: ["Можно, но есть ход точнее.", "Ничего страшного, но можно было точнее."],
  mistake: ["Подожди, здесь есть проблема.", "Давай посмотрим на этот ход ещё раз."],
  miss: ["Тут был хороший шанс, не спеши.", "Остановись на секунду: здесь есть возможность получше."],
  blunder: ["Ой, осторожно!", "Стоп, это поправимо."],
};

/** Одинаковая позиция даёт одинаковую фразу, а разные чередуются. */
function pick(options: string[], seed: string): string {
  let hash = 7;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

/** Реплика тренера без ИИ. */
export function templateComment(facts: TurnFacts): string {
  const parts: string[] = [];
  if (facts.player) {
    parts.push(pick(PRAISE[facts.player.cls], facts.board));
    if (facts.player.better) parts.push(`Сильнее было: ${facts.player.better}.`);
    else parts.push(...facts.player.notes.slice(0, facts.paused ? 2 : 1));
  }
  // Об ответе на ошибку уже сказано в объяснении, почему ход плохой.
  if (facts.coach && !facts.paused) {
    parts.push(`${facts.player ? "Мой ответ" : "Мой ход"}: ${facts.coach.move}.`);
    if (facts.coach.threat) parts.push(facts.coach.threat);
    else if (facts.coach.notes[0]) parts.push(facts.coach.notes[0]);
  }
  return parts.join(" ");
}

/** Ход вернули, и прошлая реплика больше не про эту позицию. Если это была ошибка, напоминаем, в чём она. */
export function takeBackComment(mistake: { move: string; note?: string } | null): string {
  if (!mistake) return "Ход вернули. Попробуй другую идею.";
  if (!mistake.note) return "Ход вернули. Подумай ещё раз, спешить некуда.";
  return `Ход вернули, спешить некуда. Напомню, что не так с ходом «${mistake.move}». ${mistake.note}`;
}

export type GameOutcome = "win" | "loss" | "draw";

export function outcomeComment(outcome: GameOutcome, reason: string): string {
  if (outcome === "win") return `${reason} Поздравляю, это твоя победа! Давай посмотрим, что получилось лучше всего.`;
  if (outcome === "loss") return `${reason} В этот раз победа за мной, но партия была полезной. Посмотрим ключевые моменты?`;
  return `${reason} Ничья. Давай разберём, где можно было сыграть на победу.`;
}
