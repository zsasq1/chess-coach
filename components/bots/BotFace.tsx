import type { Bot } from "@/lib/bots";
import { asset } from "@/lib/site";

const TEAL = "#2c5f5f, #12302f", PLUM = "#5f4362, #33213a", BRICK = "#7c4335, #43201a", BLUE = "#3c597b, #1c2c43", OCHRE = "#80622e, #463313", MOSS = "#56643a, #2b341a";
/** Фон за портретом: у соседей по списку он разный. */
const BACK: Record<string, string> = {
  tyoma: TEAL, lida: PLUM, gosha: BRICK,
  sonya: BLUE, boris: OCHRE, zhanna: MOSS, artur: TEAL,
  marina: PLUM, rustam: BRICK, lev: OCHRE,
  vera: BLUE, atom: TEAL,
};

/** Картинки рисует scripts/build-bots.mts. */
export const portrait = (bot: Bot, big = false): string => `/bots/${big ? "" : "small/"}${bot.id}.webp`;

/**
 * Портрет бота. big — для крупного места: маленькая картинка видна сразу, большая ложится поверх, когда готова.
 * Картинки больше 500 КБ в памяти (около 357×357) Safari рисует с опозданием, даже уже загруженные.
 */
export function BotFace({ bot, big = false, className = "" }: { bot: Bot; big?: boolean; className?: string }) {
  const layers = [...(big ? [portrait(bot, true)] : []), portrait(bot)].map((path) => `url(${asset(path)})`);
  return (
    <span
      aria-hidden="true"
      data-testid="bot-face"
      className={`block aspect-square bg-cover bg-center bg-no-repeat ${className}`}
      style={{ backgroundImage: `${layers.join()}, radial-gradient(95% 95% at 30% 25%, ${BACK[bot.id] ?? TEAL})` }}
    />
  );
}
