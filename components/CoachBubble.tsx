import type { ReactNode } from "react";
import type { Mood } from "@/lib/coach/emotions";
import { CoachFace } from "./CoachFace";

/** Главный элемент сайта: тренер и его реплика. */
export function CoachBubble({
  mood, cue, name, typing, children,
}: {
  mood: Mood;
  /** Меняется с каждой новой репликой. */
  cue?: string;
  name: string;
  typing?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3.5">
      <CoachFace mood={mood} cue={cue} loop={typing} className="w-[5.5rem] shrink-0 rounded-xl wide:w-28" />
      <div className="relative min-w-0 flex-1 rounded-xl rounded-tl-none bg-paper px-4 py-3 text-paper-ink">
        <svg viewBox="0 0 12 14" className="absolute top-0 -left-[0.6875rem] w-3 text-paper" aria-hidden="true">
          <path d="M12 0v14C10 7 6 2 0 0z" fill="currentColor" />
        </svg>
        <div aria-live="polite" className="min-h-11" data-testid="coach-bubble">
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
