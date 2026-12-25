import type { Bot } from "@/lib/bots";

/** Портрет бота. */
export function BotFace({ bot, className = "" }: { bot: Bot; className?: string }) {
  return (
    <span aria-hidden="true" data-testid="bot-face" className={`grid aspect-square place-items-center overflow-hidden bg-[#011e20] text-2xl font-extrabold ${className}`}>
      {bot.name[0]}
    </span>
  );
}
