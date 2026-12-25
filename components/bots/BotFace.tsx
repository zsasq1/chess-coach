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

/** Портрет бота. Картинки рисует scripts/build-bots.mts. */
export function BotFace({ bot, className = "" }: { bot: Bot; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="bot-face"
      className={`block aspect-square bg-cover bg-center bg-no-repeat ${className}`}
      style={{ backgroundImage: `url(${asset(`/bots/${bot.id}.webp`)}), radial-gradient(95% 95% at 30% 25%, ${BACK[bot.id] ?? TEAL})` }}
    />
  );
}
