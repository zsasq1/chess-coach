"use client";

import type { Color } from "chess.js";
import { BOTS, type Bot } from "@/lib/bots";
import { PageBody } from "../Page";
import { BotFace } from "./BotFace";

/** Выбор бота и цвета. */
export function BotPicker({ onStart }: { onStart: (options: { bot: Bot; color: Color }) => void }) {
  return (
    <PageBody title="Боты">
      <ul className="cascade flex flex-col gap-2">
        {BOTS.map((bot) => (
          <li key={bot.id}>
            <button type="button" className="btn w-full" onClick={() => onStart({ bot, color: Math.random() < 0.5 ? "w" : "b" })}>
              <BotFace bot={bot} className="size-10 rounded-lg" /> {bot.name} ({bot.rating})
            </button>
          </li>
        ))}
      </ul>
    </PageBody>
  );
}
