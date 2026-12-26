"use client";

import type { Color } from "chess.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BOT_GROUPS, BOTS, botOf, type Bot } from "@/lib/bots";
import { useSettings } from "@/lib/game/settings";
import { unlockVoice } from "@/lib/voice";
import { keepImages } from "../keepImages";
import { PageBody } from "../Page";
import { PieceImage } from "../PieceImage";
import { BotFace, portrait } from "./BotFace";

const LAST = "last-bot";
const SIDES: { value: Color | "random"; label: string }[] = [
  { value: "w", label: "Белые" },
  { value: "random", label: "Случайно" },
  { value: "b", label: "Чёрные" },
];

/** Последний соперник, а в первый раз самый близкий по силе к ученику. */
function firstBot(): Bot {
  let last = null;
  try {
    last = botOf(localStorage.getItem(LAST));
  } catch {}
  const { level } = useSettings.getState();
  const far = (bot: Bot) => Math.abs(bot.rating - level);
  return last ?? BOTS.reduce((best, bot) => (far(bot) < far(best) ? bot : best));
}

/** Выбор бота и цвета. На телефоне прокручивается только список: соперник и кнопка «Играть» всегда на виду. Боком список стоит справа от них. */
export function BotPicker({
  onStart, problem, onRetry,
}: {
  onStart: (options: { bot: Bot; color: Color }) => void;
  /** Партии не прочитались: вдруг среди них есть незаконченная. */
  problem?: string | null;
  onRetry?: () => void;
}) {
  const [bot, setBot] = useState(firstBot);
  const [side, setSide] = useState<Color | "random">("random");
  const list = useRef<HTMLDivElement>(null);

  // Выбранный бот может стоять ниже края списка: прокручиваем до конца его группы.
  useLayoutEffect(() => {
    const group = list.current!.querySelector<HTMLElement>("section:has(:checked)")!;
    list.current!.scrollTop = group.offsetTop + group.offsetHeight - list.current!.clientHeight;
  }, []);

  // Большие портреты загружаем, когда экран уже появился: тогда выбор другого бота меняет лицо сразу.
  useEffect(() => {
    const timer = setTimeout(() => keepImages(BOTS.map((each) => portrait(each, true))), 600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <PageBody title="Боты" fit>
      <form
        className="flex h-[calc(var(--screen)-var(--topbar))] flex-col low:grid low:grid-cols-[20.5rem_minmax(0,1fr)] low:grid-rows-[auto_minmax(0,1fr)_auto] wide:grid wide:h-[calc(100vh-7.5rem)] wide:max-h-[54rem] wide:min-h-[34rem] wide:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)] wide:grid-rows-[auto_minmax(0,1fr)_auto] wide:gap-x-10"
        onSubmit={(event) => {
          event.preventDefault();
          unlockVoice();
          try {
            localStorage.setItem(LAST, bot.id);
          } catch {}
          onStart({ bot, color: side === "random" ? (Math.random() < 0.5 ? "w" : "b") : side });
        }}
      >
        {problem && (
          <div role="alert" className="mx-4 mb-3 flex shrink-0 items-center gap-3 rounded-lg bg-alarm/20 py-2 pr-2 pl-3 text-sm low:col-span-2 wide:col-span-2 wide:mx-0 wide:mb-5">
            <p className="flex-1">{problem}</p>
            <button type="button" className="btn shrink-0" onClick={onRetry}>Ещё раз</button>
          </div>
        )}
        <section aria-label="Соперник" className="flex shrink-0 gap-3.5 px-4 pt-1 pb-3 tiny:min-h-42 tall:pb-4 low:row-start-2 low:items-center wide:row-start-2 wide:min-h-0 wide:flex-col wide:gap-0 wide:rounded-t-xl wide:bg-panel wide:p-5">
          <BotFace key={bot.id} bot={bot} big className="h-32 w-[5.75rem] low:w-[4.75rem] shrink-0 animate-appear rounded-xl [--from-y:0] tall:h-40 tall:w-[7.25rem] wide:h-auto! wide:min-h-0 wide:w-full! wide:flex-1" />
          <div aria-live="polite" className="flex min-w-0 flex-1 flex-col wide:flex-none">
            <h2 className="flex items-baseline justify-between gap-2 text-xl font-bold tiny:text-base low:text-lg wide:mt-4 wide:text-3xl wide:font-extrabold">
              <span className="truncate">{bot.name}</span> <span className="tabular-nums">{bot.rating}</span>
            </h2>
            <p className="mt-0.5 text-sm/snug text-muted tiny:mb-1 low:mb-2 tall:text-[0.9375rem]/snug wide:mt-1 wide:min-h-[2lh] wide:text-base/snug">{bot.about}</p>
            {/* На компьютере облачко лежит на портрете и растёт вверх: портрет от длины реплики не меняется. */}
            <div className="mt-auto wide:relative wide:order-first wide:mt-0 wide:h-4">
              <p className="relative w-fit rounded-xl rounded-bl-none bg-paper px-3 py-1.5 text-sm/snug text-paper-ink tall:py-2 tall:text-[0.9375rem]/snug wide:absolute wide:inset-x-4 wide:bottom-0 wide:rounded-xl wide:rounded-tl-none wide:px-4 wide:py-2.5 wide:text-base/snug wide:drop-shadow-lg">
                <svg viewBox="0 0 12 14" className="absolute bottom-0 -left-[0.6875rem] w-3 text-paper wide:-top-[0.8rem] wide:bottom-auto wide:left-0 wide:-scale-x-100" aria-hidden="true">
                  <path d="M12 14V0C10 7 6 12 0 14z" fill="currentColor" />
                </svg>
                {bot.hello}
              </p>
            </div>
          </div>
        </section>

        <div
          ref={list}
          role="radiogroup"
          aria-label="Кто играет"
          className="cascade relative min-h-0 flex-1 scroll-py-3 overflow-y-auto overscroll-contain bg-panel px-4 pt-3 pb-4 low:col-start-2 low:row-span-2 low:row-start-2 low:pb-[max(1rem,var(--safe-bottom))] wide:col-start-2 wide:row-span-2 wide:row-start-2 wide:-m-2 wide:flex wide:flex-col wide:justify-between wide:gap-5 wide:bg-transparent wide:p-2"
        >
          {BOT_GROUPS.map(({ title, bots }) => (
            <section key={title} aria-label={title} className="not-first:mt-4 wide:mt-0! xl:grid xl:grid-cols-[7.5rem_minmax(0,1fr)]">
              <h2 className="mb-2 flex items-baseline justify-between font-semibold xl:mb-0 xl:block">
                {title}
                <span className="text-sm font-normal text-muted tabular-nums xl:block">{bots[0].rating}–{bots.at(-1)!.rating}</span>
              </h2>
              <div className="grid grid-cols-4 gap-x-3 xl:gap-x-5">
                {bots.map((each) => (
                  <label key={each.id} className="relative cursor-pointer text-center text-[0.8125rem] leading-tight xl:text-[0.9375rem] xl:leading-tight">
                    {/* Кнопка во весь портрет: при выборе стрелками список прокручивается до него целиком. */}
                    <input type="radio" name="bot" className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0" checked={each === bot} onChange={() => setBot(each)} />
                    <BotFace bot={each} className="rounded-2xl outline-offset-2 transition-[filter] peer-checked:outline-3 peer-checked:outline-go peer-focus-visible:outline-brass peer-hover:brightness-110" />
                    {/* Длинное имя чуть выходит за портрет, зато стоит в одну строку. Где портреты совсем маленькие, строк две, иначе имена соседей слипаются. */}
                    <span className="mt-1.5 flex justify-center font-semibold whitespace-nowrap tiny:whitespace-normal low:max-[45rem]:whitespace-normal wide:mt-2">{each.name}</span>
                    <span className="block text-muted tabular-nums">{each.rating}</span>
                  </label>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="flex shrink-0 flex-col gap-2 px-4 pt-3 pb-[max(0.75rem,var(--safe-bottom))] tall:gap-3 low:row-start-3 wide:row-start-3 wide:gap-4 wide:rounded-b-xl wide:bg-panel wide:p-5 wide:pt-0">
          <fieldset>
            <legend className="sr-only">Твой цвет</legend>
            <div className="grid grid-cols-3 gap-2">
              {SIDES.map(({ value, label }) => (
                <label
                  key={value}
                  className="relative flex h-12 cursor-pointer items-center justify-center gap-1 rounded-xl border-2 border-transparent bg-raised text-sm tiny:text-[0.8125rem] low:text-[0.8125rem] wide:max-xl:text-[0.8125rem] has-checked:border-go has-focus-visible:outline-3 has-focus-visible:outline-brass wide:rounded-lg"
                >
                  <input type="radio" name="side" className="sr-only" checked={side === value} onChange={() => setSide(value)} />
                  {value === "random" ? <span className="pr-1 text-2xl font-bold" aria-hidden="true">?</span> : <PieceImage piece={`${value}K`} className="-ml-1 size-9" />}
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="btn btn-big btn-go text-xl wide:min-h-14">Играть</button>
        </div>
      </form>
    </PageBody>
  );
}
