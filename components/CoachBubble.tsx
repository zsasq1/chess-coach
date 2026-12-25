import type { ReactNode } from "react";
import type { Mood } from "@/lib/coach/emotions";
import { CoachFace } from "./CoachFace";

/** Главный элемент сайта: тренер и его реплика. Если места мало, длинная реплика прокручивается внутри облачка. */
export function CoachBubble({
  mood, name, typing, stage = false, text = "", children,
}: {
  mood: Mood;
  name: string;
  typing?: boolean;
  /** На экране с доской: на телефоне портрет во всю высоту блока, а облачко рядом с ним по центру. */
  stage?: boolean;
  /** Кегль и высота строки. На экране с доской по ним считается, сколько целых строк покажет облачко. */
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`flex max-h-full min-h-0 items-end gap-3.5 ${stage ? "max-wide:h-full max-wide:items-center" : ""}`}>
      <CoachFace
        mood={mood}
        className={`shrink-0 rounded-xl wide:w-28 ${
          stage
            ? "max-wide:aspect-2/3 tall:max-wide:aspect-5/7 max-wide:h-full max-wide:bg-center wide:tall:w-[5.5rem] max-wide:[&>canvas]:object-cover"
            : "w-[4.75rem] tall:w-[5.5rem]"
        }`}
      />
      <div className="relative flex max-h-full min-h-0 min-w-0 flex-1 flex-col rounded-xl rounded-bl-none bg-paper text-paper-ink">
        <svg viewBox="0 0 12 14" className="absolute bottom-0 -left-[0.6875rem] w-3 text-paper" aria-hidden="true">
          <path d="M12 14V0C10 7 6 12 0 14z" fill="currentColor" />
        </svg>
        <div aria-live="polite" className={`scroll-cue min-h-14 overflow-y-auto rounded-[inherit] px-4 py-3 ${text} ${stage ? "max-wide:[align-content:safe_center] max-wide:[--edge:0.75rem] coach-lg:[--edge:1.25rem]" : ""} ${stage && text ? "speech max-wide:max-h-(--fits) max-wide:min-h-[min(3.5rem,var(--fits))]" : ""}`} data-testid="coach-bubble">
          {typing ? (
            <span className="flex h-7 items-center gap-1.5" role="status" aria-label={`${name} думает`}>
              {[0, 1, 2].map((i) => (
                <span key={i} className="typing-dot size-2 rounded-full bg-paper-ink" style={{ animationDelay: `${i * 0.18}s` }} />
              ))}
            </span>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}
