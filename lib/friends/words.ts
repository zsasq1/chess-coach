import { plural } from "../chess/pieces";
import { timeLabel, type Challenge, type ChallengeOptions, type Friend } from "./protocol";

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** «В сети», «Играет», «В сети 2 часа назад». Часы телефона и сервера могут расходиться, поэтому «через минуту» не бывает. */
export function presence({ online, playing, seen }: Pick<Friend, "online" | "playing" | "seen">, now: number): string {
  if (playing) return "Играет";
  if (online) return "В сети";
  const ago = now - seen;
  if (ago < 2 * MINUTE) return "В сети минуту назад";
  const count = (n: number, one: string, few: string, many: string) => `В сети ${n} ${plural(n, one, few, many)} назад`;
  // «Мин»: с целым словом строка не вошла бы в карточку.
  if (ago < HOUR) return count(Math.floor(ago / MINUTE), "мин", "мин", "мин");
  if (ago < DAY) return count(Math.floor(ago / HOUR), "час", "часа", "часов");
  if (ago < 2 * DAY) return "В сети вчера";
  if (ago < 30 * DAY) return count(Math.floor(ago / DAY), "день", "дня", "дней");
  return "Давно не в сети";
}

/** Счёт с моей стороны: «Счёт 3 : 1, ничьих 2». */
export function scoreText({ won, lost, drawn }: Friend["score"]): string {
  if (won + lost + drawn === 0) return "Вы ещё не играли";
  return `Счёт ${won} : ${lost}${drawn ? `, ничьих ${drawn}` : ""}`;
}

const SIDE = { w: "белыми", b: "чёрными" } as const;
/** Условия вызова глазами того, кому он пришёл (или того, кто вызвал, если mine). */
export function terms({ time, color, rated }: ChallengeOptions, mine = false): string {
  const side = color === "random" ? "цвет случайный" : `ты играешь ${SIDE[mine ? color : color === "w" ? "b" : "w"]}`;
  return `${timeLabel(time)}, ${rated ? "на рейтинг" : "без рейтинга"}, ${side}`;
}
/** Вызов уже принят, а вызвавшего на сайте нет. */
export const agreedText = (name: string): string => `Вызов принят. Партия начнётся, когда ${name} вернётся на сайт`;
export const callText = ({ from, rematchOf }: Challenge): string => `${from.name} ${rematchOf ? "предлагает реванш" : "вызывает тебя"}`;
