import type { Color } from "chess.js";
import type { ReactNode } from "react";
import type { Mood } from "@/lib/coach/emotions";
import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "./CoachBubble";
import { classColor } from "./MoveBadge";
import { PieceImage } from "./PieceImage";

/** Реплика о ходе: сначала короткая оценка, потом пояснение. */
export type Remark = { verdict?: string; good?: boolean; text: string };

const TEXT = "text-lg/snug max-wide:text-[0.9375rem]/snug coach-lg:text-lg/snug";
/** Длинные реплики на телефоне мельче: иначе конец не виден. LONG и LONGEST — с какой длины. */
const LONG = 72;
const TEXT_SMALL = "text-lg/snug max-wide:text-sm/snug coach-lg:text-base/snug";
const LONGEST = 104;
/** На низком экране строки ещё и теснее: иначе вместо пяти входят четыре. От 400 точек в ширину кегль чуть крупнее: строк входит столько же. */
const TEXT_SMALLEST = "text-lg/snug max-wide:text-sm/[1.05rem] max-wide:[--edge:0.375rem]! coach-lg:text-sm/snug coach-lg:[--edge:1.25rem]! min-[25rem]:coach-lg:text-[0.9375rem]/[1.3125rem]";

/** Тренер над доской с заданием. note — добавка отдельной строкой. */
export function RemarkBubble({ remark, mood, small, note }: { remark: Remark; mood: Mood; small: boolean; note?: string | null }) {
  const coachName = useSettings((state) => state.coachName);
  // Добавка начинается с новой строки, поэтому места ей нужно чуть больше.
  const length = (remark.verdict ?? "").length + remark.text.length + (note ? note.length + 9 : 0);
  const text = length > LONGEST ? TEXT_SMALLEST : small || length > LONG ? TEXT_SMALL : TEXT;
  return (
    // На компьютере место под реплику занято сразу: список ходов и кнопки под ней не прыгают от её длины.
    <div className="max-wide:h-full wide:flex wide:min-h-40 wide:flex-col wide:justify-end">
      <CoachBubble stage mood={mood} name={coachName} text={text}>
        <p key={`${remark.verdict}${remark.text}`} className="animate-appear">
          {remark.verdict && (
            <strong style={{ color: `color-mix(in srgb, ${classColor(remark.good ? "best" : "mistake")} 72%, black)` }}>{remark.verdict} </strong>
          )}
          {remark.text}
        </p>
        {note && <p key={note} role="status" className="animate-appear wide:mt-1">{note}</p>}
      </CoachBubble>
    </div>
  );
}

/** Строка под доской: чьими фигурами сейчас ходить и полоса подхода. */
export function SideRow({ side, label = `Ты играешь ${side === "w" ? "белыми" : "чёрными"}`, strip }: { side: Color; label?: ReactNode; strip?: ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-2 px-4 pt-2 text-sm/5 text-muted wide:px-0">
      <PieceImage piece={`${side}K`} className="size-5 shrink-0" />
      <p className="whitespace-nowrap">{label}</p>
      {strip && <div className="min-w-0 flex-1 pl-2">{strip}</div>}
    </div>
  );
}
