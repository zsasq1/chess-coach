"use client";

import type { Color } from "chess.js";
import { useState } from "react";
import { LEVEL_STEP, MAX_LEVEL, MIN_LEVEL } from "@/lib/engine/opponent";
import { useSettings } from "@/lib/game/settings";
import { STYLE_WORDS, STYLES, type Style } from "@/lib/game/styles";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { PieceImage } from "./PieceImage";

type Side = Color | "random";
const SIDES: { value: Side; label: string; piece: string | null }[] = [
  { value: "w", label: "Белые", piece: "wK" },
  { value: "random", label: "Случайно", piece: null },
  { value: "b", label: "Чёрные", piece: "bK" },
];

export function levelText(level: number): string {
  if (level <= 500) return "Часто зевает фигуры и редко видит угрозы";
  if (level <= 700) return "Замечает простые взятия, но легко ошибается";
  if (level <= 900) return "Забирает то, что плохо стоит, но теряется в сложных позициях";
  if (level <= 1100) return "Наказывает за зевки и строит простые угрозы";
  if (level <= 1300) return "Видит вилки и связки, ошибается редко";
  if (level <= 1600) return "Играет крепко и не прощает ошибок";
  return "Очень сильный соперник";
}

export function SetupPanel({
  onStart, lockedSide, intro, className,
}: {
  onStart: (options: { color: Color; level: number; style: Style }) => void;
  lockedSide?: Color;
  intro?: string;
  className?: string;
}) {
  const { level, style, change, coachName } = useSettings();
  const [side, setSide] = useState<Side>("random");
  const fill = ((level - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL)) * 100;
  return (
    <div className={["stage cascade grow wide:flex wide:flex-col wide:gap-4 tall:wide:gap-8", className].filter(Boolean).join(" ")}>
      <CoachBubble mood="hello" name={coachName}>
        <p>{intro ?? "Привет! Сыграем? Я буду объяснять каждый ход, а если ошибёшься, ход можно вернуть."}</p>
      </CoachBubble>

      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="level" className="font-semibold">Сила тренера</label>
          <output htmlFor="level" className="text-3xl font-extrabold tabular-nums">{level}</output>
        </div>
        <input
          id="level"
          type="range"
          className="range mt-1 max-wide:-mt-1 max-wide:-mb-2 max-wide:h-11!"
          min={MIN_LEVEL}
          max={MAX_LEVEL}
          step={LEVEL_STEP}
          value={level}
          style={{ "--fill": `${fill}%` } as React.CSSProperties}
          onChange={(event) => {
            const level = Number(event.target.value);
            useSettings.setState({ level });
            // Настройки ещё читаются: без этого прочитанный уровень затёр бы только что выбранный.
            if (!useSettings.getState().loaded) void change({ level });
          }}
          onPointerUp={() => void change({ level: useSettings.getState().level })}
          onKeyUp={() => void change({ level: useSettings.getState().level })}
        />
        <p className="min-h-12 text-muted max-wide:tall:-mb-3">{levelText(level)}</p>
      </div>

      <fieldset>
        <legend className="mb-2 font-semibold">Характер</legend>
        <div className="grid grid-cols-4 gap-2">
          {STYLES.map((value) => (
            <label
              key={value}
              className="flex h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-transparent bg-raised wide:rounded-lg has-checked:border-go has-focus-visible:outline-3 has-focus-visible:outline-brass"
            >
              <input type="radio" name="style" className="sr-only" checked={style === value} onChange={() => void change({ style: value })} />
              <Icon name={value} />
              <span className="text-[0.8125rem] leading-none">{STYLE_WORDS[value].label}</span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-muted">{STYLE_WORDS[style].about}</p>
      </fieldset>

      {!lockedSide && (
        <fieldset className="flex flex-col wide:grow">
          <legend className="mb-2 font-semibold">Твой цвет</legend>
          <div className="grid h-24 grid-cols-3 gap-3 tall:h-44 wide:h-auto! wide:max-h-20 wide:grow wide:gap-2 tall:wide:max-h-44">
            {SIDES.map(({ value, label, piece }) => (
              <label
                key={value}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-raised py-1 tall:py-2 wide:flex-row wide:gap-1 wide:rounded-lg tall:wide:flex-col tall:wide:gap-0 has-checked:border-go has-focus-visible:outline-3 has-focus-visible:outline-brass"
              >
                <input type="radio" name="side" className="sr-only" checked={side === value} onChange={() => setSide(value)} />
                {piece ? <PieceImage piece={piece} className="size-14 max-wide:tall:size-24 wide:size-9 tall:wide:size-16" /> : <span className="grid h-14 place-items-center text-4xl font-bold max-wide:tall:h-24 wide:h-9 wide:text-2xl tall:text-5xl tall:wide:h-16 tall:wide:text-4xl" aria-hidden="true">?</span>}
                <span className="text-sm">{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <button
        type="button"
        className="btn btn-big btn-go text-xl wide:mt-auto wide:min-h-14"
        onClick={() => {
          unlockVoice();
          const color = lockedSide ?? (side === "random" ? (Math.random() < 0.5 ? "w" : "b") : side);
          onStart({ color, level, style });
        }}
      >
        Начать партию
      </button>
    </div>
  );
}
