"use client";

import type { Color } from "chess.js";
import { useState } from "react";
import { LEVEL_STEP, MAX_LEVEL, MIN_LEVEL } from "@/lib/engine/opponent";
import { useSettings } from "@/lib/game/settings";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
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
  onStart: (options: { color: Color; level: number }) => void;
  lockedSide?: Color;
  intro?: string;
  className?: string;
}) {
  const { level, change, coachName } = useSettings();
  const [side, setSide] = useState<Side>("w");
  const fill = ((level - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL)) * 100;
  return (
    <div className={["stage cascade grow wide:flex wide:flex-col wide:gap-6 tall:wide:gap-8", className].filter(Boolean).join(" ")}>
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
          onChange={(event) => useSettings.setState({ level: Number(event.target.value) })}
          onPointerUp={() => void change({ level: useSettings.getState().level })}
          onKeyUp={() => void change({ level: useSettings.getState().level })}
        />
        <p className="min-h-12 text-muted max-wide:-mb-3">{levelText(level)}</p>
      </div>

      {!lockedSide && (
        <fieldset className="flex flex-col wide:grow">
          <legend className="mb-2 font-semibold">Твой цвет</legend>
          <div className="grid h-36 grid-cols-3 gap-3 tall:h-44 wide:h-auto! wide:max-h-36 wide:grow wide:gap-2 tall:wide:max-h-44">
            {SIDES.map(({ value, label, piece }) => (
              <label
                key={value}
                className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-raised py-2 wide:rounded-lg has-checked:border-go has-focus-visible:outline-3 has-focus-visible:outline-brass"
              >
                <input type="radio" name="side" className="sr-only" checked={side === value} onChange={() => setSide(value)} />
                {piece ? <PieceImage piece={piece} className="size-14 max-wide:size-20 tall:size-24" /> : <span className="grid h-14 place-items-center text-4xl max-wide:h-20 tall:h-24 tall:text-5xl font-bold" aria-hidden="true">?</span>}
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
          onStart({ color, level });
        }}
      >
        Начать партию
      </button>
    </div>
  );
}
