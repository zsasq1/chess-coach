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
  book: ["Так начинают многие.", "Начало знакомое, молодец.", "Проверено временем."],
  forced: ["Тут всё понятно.", "Идём дальше."],
  inaccuracy: ["Ничего страшного.", "Бывает, идём дальше."],
  mistake: ["Подожди, не спеши.", "Давай посмотрим ещё раз."],
  miss: ["Остановись на секунду.", "Не спеши, присмотрись."],
  blunder: ["Ой, осторожно!", "Стоп, это поправимо."],
};

/** Ход хороший, а положение тяжёлое. Говорится вместо похвалы и один раз, пока положение не выправится. */
export const HARD_WORDS = ["Позиция трудная, но борьба не окончена.", "Положение непростое, но сдаваться рано."];

/** Хорошие ходы в почти безнадёжном положении: без восторгов, но и без уныния. */
export const STEADY_WORDS = ["Играем дальше.", "Держись и жди моих ошибок.", "Ищи шахи: вдруг я зевну."];
const CHEERS: MoveClass[] = ["best", "excellent", "good"];

/** Одинаковая позиция даёт одинаковую фразу, а разные чередуются. */
function pick(options: string[], seed: string): string {
  let hash = 7;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

/** Столько знаков вместе с названием значка входит в облачко на телефоне без прокрутки. */
export const ROOM = 112;

/** Реплика тренера без ИИ. Если всё не помещается, остаётся самое важное, а порядок не меняется. hello — с чего начать. */
export function templateComment({ player, coach, paused, hard, lost, board }: TurnFacts, hello?: string | null): string {
  /** rank 0 — без этого нельзя; чем больше число, тем раньше фраза уходит. */
  const parts: { text: string; rank: number }[] = [];
  const add = (text: string | null | undefined, rank: number) => text && parts.push({ text, rank });
  // Угроза важнее знакомства, если вместе они не помещаются.
  add(hello, coach?.threat ? 1 : 0);
  if (player) {
    const words = hard ? HARD_WORDS : lost && CHEERS.includes(player.cls) ? STEADY_WORDS : PRAISE[player.cls];
    // О потерянной фигуре не говорят «ничего страшного». А слова о трудной позиции уступают место угрозе.
    if (hard || !player.slip) add(pick(words, board), hard ? (coach?.threat ? 1 : 0) : 3);
    const [note, more] = player.notes;
    const better = player.better && `Сильнее было: ${player.better}.`;
    if (player.slip) add(note, 1);
    if (better) add(better, player.slip ? 2 : 1);
    else if (!player.slip) add(note, paused ? 0 : 1);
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
  // Утешение без самого совета ни о чём не говорит.
  const hollow = Boolean(player?.better) && !kept.some(({ rank }) => rank === 1);
  return parts.filter((part) => kept.includes(part) && !(hollow && part.rank === 3)).map(({ text }) => text).join(" ");
}

/** Ход вернули, и прошлая реплика больше не про эту позицию. Если это была ошибка, напоминаем, в чём она. */
export function takeBackComment(mistake: { move: string; note?: string } | null): string {
  if (!mistake) return "Ход вернули. Попробуй другую идею.";
  if (!mistake.note) return "Ход вернули. Подумай ещё раз, спешить некуда.";
  const note = mistake.note.replace(/^Теперь у меня есть /, "После него у меня был бы ");
  return `Ход вернули, спешить некуда. Почему не «${mistake.move}»? ${note}`;
}

export type GameOutcome = "win" | "loss" | "draw";

/** Главная мысль о партии, если её отчёт ещё не загрузился: без сети тренер всё равно договаривает партию. */
export const OUTCOME_WORDS: Record<GameOutcome, string> = {
  win: "Поздравляю, это твоя победа! Давай посмотрим, что получилось лучше всего.",
  loss: "В этот раз победа за мной, но партия была полезной. Посмотрим ключевые моменты?",
  draw: "Ничья. Давай разберём, где можно было сыграть на победу.",
};
