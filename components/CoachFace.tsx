"use client";

import { useEffect, useRef } from "react";
import times from "@/lib/coach/emotion-times.json";
import { emotionOf, GAME_EMOTIONS, HOLD, type Emotion, type Mood } from "@/lib/coach/emotions";
import { asset } from "@/lib/site";

const SIZE = 256;
const pictures = new Map<Emotion, Promise<HTMLImageElement>>();

/** Полоса кадров одной эмоции. Загружается один раз, после сбоя — заново. */
function picture(emotion: Emotion): Promise<HTMLImageElement> {
  let ready = pictures.get(emotion);
  if (!ready) {
    const image = new Image();
    image.src = asset(`/coach/${emotion}.webp`);
    ready = image.decode().then(() => image);
    ready.catch(() => pictures.delete(emotion));
    pictures.set(emotion, ready);
  }
  return ready;
}

/** Загружает эмоции заранее и по одной, чтобы во время партии лицо менялось сразу. */
export async function preloadFaces(signal?: AbortSignal, emotions: readonly Emotion[] = GAME_EMOTIONS): Promise<void> {
  for (const emotion of emotions) {
    if (signal?.aborted) return;
    await picture(emotion).catch(() => undefined);
  }
}

const HIDDEN = { opacity: 0, filter: "blur(6px)" };
const SHOWN = { opacity: 1, filter: "blur(0px)" };

/** Последняя сыгранная эмоция: если портрет открыт заново, например в чате, она не повторяется. */
let played: Emotion | null = null;
/** Новый повод: та же эмоция сыграет ещё раз, даже если спокойного лица между ними не было. */
export function forgetPlayed(): void {
  played = null;
}

/**
 * Портрет тренера: спокойное лицо, поверх него мягко проступает эмоция.
 * Анимация идёт один раз, останавливается на выразительном кадре и ждёт следующей реплики.
 */
export function CoachFace({ mood = "calm", className = "" }: { mood?: Mood; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const layer = canvas.current!;
    const brush = layer.getContext("2d")!;
    const emotion = emotionOf(mood);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    if (!emotion) {
      played = null;
      layer.style.opacity = "0";
      layer.animate([SHOWN, HIDDEN], { duration: 420, easing: "ease-out" });
      return;
    }
    picture(emotion).then(
      (image) => {
        if (gone) return;
        const draw = (frame: number) => brush.drawImage(image, 0, frame * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
        const last = HOLD[emotion];
        const still = played === emotion || matchMedia("(prefers-reduced-motion: reduce)").matches;
        played = emotion;
        layer.style.opacity = "1";
        if (still) return draw(last);
        layer.animate([HIDDEN, SHOWN], { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
        const play = (frame: number) => {
          draw(frame);
          if (frame < last) timer = setTimeout(play, times[emotion][frame], frame + 1);
        };
        play(0);
      },
      () => {
        if (!gone) layer.style.opacity = "0";
      },
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [mood]);

  return (
    <div
      aria-hidden="true"
      data-testid="coach-face"
      data-mood={mood}
      className={`aspect-square overflow-hidden bg-[#011e20] bg-cover ${className}`}
      style={{ backgroundImage: `url(${asset("/coach/calm.webp")})` }}
    >
      <canvas ref={canvas} width={SIZE} height={SIZE} className="block size-full opacity-0" />
    </div>
  );
}
