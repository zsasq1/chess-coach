"use client";

import { useEffect, useRef } from "react";
import times from "@/lib/coach/emotion-times.json";
import { EMOTION_NAMES, emotionOf, HOLD, type Emotion, type Mood } from "@/lib/coach/emotions";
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
export async function preloadFaces(signal: AbortSignal): Promise<void> {
  for (const emotion of EMOTION_NAMES) {
    if (signal.aborted) return;
    await picture(emotion).catch(() => undefined);
  }
}

/**
 * Портрет тренера. Анимация проигрывается вместе с репликой и замирает, чтобы не отвлекать от доски.
 * cue — номер реплики: с новой репликой та же эмоция играет снова. loop — играть, пока тренер занят.
 */
export function CoachFace({ mood = "calm", cue, loop = false, className = "" }: { mood?: Mood; cue?: string; loop?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const brush = canvas.current!.getContext("2d")!;
    const emotion = emotionOf(mood);
    const rest = () => brush.clearRect(0, 0, SIZE, SIZE);
    if (!emotion) return rest();
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    picture(emotion).then(
      (image) => {
        if (gone) return;
        const frames = times[emotion];
        const draw = (frame: number) => brush.drawImage(image, 0, frame * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return draw(HOLD[emotion]);
        const last = frames.length + HOLD[emotion];
        const play = (step: number) => {
          const frame = step % frames.length;
          draw(frame);
          if (loop || step < last) timer = setTimeout(play, frames[frame], step + 1);
        };
        play(0);
      },
      () => gone || rest(),
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [mood, cue, loop]);

  return (
    <canvas
      ref={canvas}
      width={SIZE}
      height={SIZE}
      aria-hidden="true"
      data-testid="coach-face"
      data-mood={mood}
      className={`block aspect-square bg-[#011e20] bg-cover ${className}`}
      // Спокойное лицо под анимацией: видно до её загрузки и между репликами.
      style={{ backgroundImage: `url(${asset("/coach/calm.webp")})` }}
    />
  );
}
