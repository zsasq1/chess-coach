import type { ReactNode } from "react";

/**
 * Экран тренировки: дебюты, задачи, уроки.
 * На телефоне всё помещается на один экран, а блоки стоят с равными промежутками: это делает .stage.
 * Высота блоков постоянная, поэтому доска не прыгает от длины реплики.
 * На компьютере доска слева, остальное справа. top — строка над тренером, below — то, до чего можно прокрутить.
 */
export function TrainerLayout({ top, coach, board, children, below }: { top?: ReactNode; coach: ReactNode; board: ReactNode; children?: ReactNode; below?: ReactNode }) {
  return (
    <div
      className={`wide:grid wide:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] wide:gap-x-6 wide:gap-y-4 ${
        top ? "wide:grid-rows-[auto_auto_auto_1fr]" : "wide:grid-rows-[auto_auto_1fr]"
      }`}
    >
      {/* --gap — наименьший промежуток. Он же стоит по краям, иначе крайние вышли бы уже остальных. */}
      <div className="stage h-[max(calc(var(--screen)-var(--topbar)),34rem)] gap-y-(--gap) pt-(--gap) pb-[calc(var(--gap)+env(safe-area-inset-bottom))] [--coach:8.25rem] [--gap:0.625rem] tall:[--coach:12.5rem] tall:[--gap:1rem] wide:contents">
        {top && <div className="wide:col-start-2">{top}</div>}
        <div className={`stage-coach px-4 wide:col-start-2 wide:px-0 ${top ? "wide:tall:-mt-2" : ""}`}>{coach}</div>
        {/* На совсем низком экране доска чуть уже: тренеру нужны хотя бы четыре строки. */}
        <div
          className={`mx-auto w-full tall:max-w-[calc(var(--screen)-var(--topbar)-16rem)] wide:col-start-1 wide:row-start-1 wide:max-w-[calc(var(--screen)-9rem)]! ${
            top
              ? "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-15.5rem))] wide:row-span-4"
              : "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-13rem))] wide:row-span-3"
          }`}
        >
          {board}
        </div>
        <div className="px-4 wide:col-start-2 wide:px-0">{children}</div>
      </div>
      {below && <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:col-start-2 wide:p-0">{below}</div>}
    </div>
  );
}
