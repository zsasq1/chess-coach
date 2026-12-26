"use client";

import { useEffect } from "react";
import { ignoreEcho } from "@/lib/echo";
import { useSettings } from "@/lib/game/settings";
import { useBotGame } from "@/lib/game/store";
import { Loading, PageBody } from "../Page";
import { PlayScreen } from "../PlayScreen";
import { preloadBoard } from "../preloadBoard";
import { BotPicker } from "./BotPicker";

/** Раздел «Боты»: выбор соперника или начатая партия с ним. */
export function BotsScreen() {
  const phase = useBotGame((state) => state.phase);
  const problem = useBotGame((state) => state.saveProblem);
  // Без уровня ученика не выбрать подходящего бота. После сбоя настройки тоже считаются прочитанными.
  const loaded = useSettings((state) => state.loaded);
  const { init, start } = useBotGame.getState();
  useEffect(() => void init(), [init]);
  // «Новая партия» убирает экран партии, и её второе касание попадает уже сюда.
  useEffect(ignoreEcho, []);
  // После «Играть» доска открывается сразу, даже если сеть уже пропала.
  useEffect(() => void preloadBoard(), []);

  if (phase === "loading" || (phase === "setup" && !loaded)) return <PageBody title="Боты"><Loading /></PageBody>;
  if (phase !== "setup") return <PlayScreen against="bot" />;
  return (
    <BotPicker
      problem={problem}
      onRetry={() => {
        useBotGame.setState({ phase: "loading", saveProblem: null });
        void init();
      }}
      onStart={({ bot, color }) => start({ color, level: bot.rating, style: bot.style, bot: bot.id })}
    />
  );
}
