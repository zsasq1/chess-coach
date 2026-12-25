"use client";

import { useEffect } from "react";
import { useBotGame } from "@/lib/game/store";
import { Loading, PageBody } from "../Page";
import { PlayScreen } from "../PlayScreen";
import { BotPicker } from "./BotPicker";

/** Раздел «Боты»: выбор соперника или начатая партия с ним. */
export function BotsScreen() {
  const phase = useBotGame((state) => state.phase);
  const { init, start } = useBotGame.getState();
  useEffect(() => void init(), [init]);
  if (phase === "loading") return <PageBody title="Боты"><Loading /></PageBody>;
  if (phase === "setup") return <BotPicker onStart={({ bot, color }) => start({ color, level: bot.rating, style: bot.style, bot: bot.id })} />;
  return <PlayScreen against="bot" />;
}
