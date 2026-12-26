import { Fragment, type ReactNode } from "react";
import { MoveList } from "./MoveList";
import { StepButton } from "./review/Stage";

/** Большая кнопка в ToolRow: подпись всегда в одну строку. На самом узком экране ширина зависит от подписи: в половину ряда «Разобрать партию» не входит. */
export const BIG = "btn btn-big min-w-0 flex-1 px-1.5 whitespace-nowrap max-[24rem]:text-base tiny:flex-auto tiny:text-[0.9375rem]";

const NONE: number[] = [];

/**
 * Лента ходов со стрелками по краям. Текущий ход стоит около середины, у краёв видны только целые ходы.
 * На телефоне нажимается полоса в 44 точки, а место занимает только видимая строка.
 * На компьютере это список, а стрелки стоят под ним: высоту задаёт className.
 */
export function MoveStrip({
  moves, startFen, current, onSelect, onBack, onNext, empty, className = "",
}: {
  moves: { san: string }[];
  startFen: string;
  /** −1 — начальная позиция. */
  current: number;
  /** Нет — ходы не нажимаются, работают только стрелки. */
  onSelect?: (index: number) => void;
  /** null — дальше листать некуда. */
  onBack: (() => void) | null;
  onNext: (() => void) | null;
  /** Что написать, пока ходов нет. */
  empty?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex animate-appear items-center [--from-y:0] max-wide:h-8 max-wide:px-1 max-wide:text-[1.0625rem] wide:grid wide:grid-cols-2 wide:grid-rows-[minmax(0,1fr)_auto] wide:gap-2 ${className}`}
      data-testid="moves"
    >
      <StepButton to="back" disabled={!onBack} onClick={() => onBack?.()} />
      <div className="min-w-0 flex-1 max-wide:text-center max-wide:[&_li>span]:text-[1em] wide:order-first wide:col-span-2 wide:h-full wide:min-h-0">
        <MoveList moves={moves} startFen={startFen} current={current} keys={NONE} snap badges={false} onSelect={onSelect} empty={empty} />
      </div>
      <StepButton to="next" disabled={!onNext} onClick={() => onNext?.()} />
    </div>
  );
}

/** Нижний ряд: три кнопки Tool big без рамок, а когда нужно выбрать — большие кнопки BIG (choice). Высота одна и та же. */
export function ToolRow({ choice, children, label, className = "" }: { choice?: ReactNode; children: ReactNode; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`cascade cascade-row flex ${choice ? "gap-3 px-4" : "gap-1 px-2"} wide:gap-2 wide:px-0 ${className}`}>
      {choice || <Fragment key="tools">{children}</Fragment>}
    </div>
  );
}
