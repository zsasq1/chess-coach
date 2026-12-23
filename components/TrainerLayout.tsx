import type { ReactNode } from "react";

/**
 * Экран тренировки: дебюты, задачи, уроки.
 * На телефоне всё помещается на один экран, а блоки стоят с равными промежутками: это делает .stage.
 * Высота блоков постоянная, поэтому доска не прыгает от длины реплики.
 * На компьютере доска слева, остальное справа. top — строка над тренером, moves — лента ходов под доской,
 * below — то, до чего можно прокрутить.
 */
export function TrainerLayout({
  top, coach, board, moves, children, below,
}: {
  top?: ReactNode;
  coach: ReactNode;
  board: ReactNode;
  moves?: ReactNode;
  children?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <div className="wide:grid wide:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] wide:grid-rows-[auto_auto_auto_auto_1fr] wide:gap-x-6 wide:gap-y-4">
      <div className={`stage h-[max(calc(var(--screen)-var(--topbar)),34rem)] [--coach:8.25rem] [--gap:0.625rem] tall:[--coach:10.5rem] wide:contents ${moves ? "" : "tall:[--gap:1rem]"}`}>
        {top && <div className="wide:col-start-2">{top}</div>}
        <div className={`stage-coach px-4 wide:col-start-2 wide:px-0 ${top ? "wide:tall:-mt-2" : ""}`}>{coach}</div>
        {/* На низком экране доска чуть уже: тренеру нужны хотя бы четыре строки. */}
        <div className={`mx-auto w-full wide:col-start-1 wide:row-span-5 wide:row-start-1 wide:max-w-[calc(var(--screen)-9rem)]! ${width(Boolean(top), Boolean(moves))}`}>
          {board}
        </div>
        {moves && <div className="wide:col-start-2">{moves}</div>}
        {/* Лента и кнопки сами отступают от краёв. */}
        <div className={`wide:col-start-2 wide:px-0 ${moves ? "" : "px-4"}`}>{children}</div>
      </div>
      {below && <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:col-start-2 wide:p-0">{below}</div>}
    </div>
  );
}

/** Ширина доски на телефоне: экран без остальных блоков и самого тесного места для тренера. */
function width(top: boolean, moves: boolean): string {
  if (top && moves) return "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-18.25rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-20rem)]";
  if (moves) return "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-15.75rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-18rem)]";
  if (top) return "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-15.5rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-16rem)]";
  return "max-w-[max(18rem,calc(var(--screen)-var(--topbar)-13rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-16rem)]";
}
