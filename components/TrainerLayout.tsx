import type { ReactNode } from "react";

/**
 * Экран тренировки: дебюты, задачи, уроки.
 * На телефоне реплика тренера, доска и кнопки помещаются на один экран, и доска не прыгает от длины реплики.
 * На компьютере доска слева, остальное справа. below — то, до чего можно прокрутить.
 */
export function TrainerLayout({ coach, board, children, below }: { coach: ReactNode; board: ReactNode; children?: ReactNode; below?: ReactNode }) {
  return (
    <div className="wide:grid wide:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] wide:grid-rows-[auto_auto_1fr] wide:gap-x-6 wide:gap-y-4">
      <div className="flex h-[max(calc(var(--screen)-var(--topbar)),34rem)] flex-col wide:contents">
        <div className="flex min-h-0 flex-1 flex-col justify-end px-3 pt-1 pb-3 wide:col-start-2 wide:row-start-1 wide:p-0">{coach}</div>
        <div className="mx-auto w-full max-w-[max(18rem,calc(var(--screen)-var(--topbar)-13rem))] shrink-0 wide:col-start-1 wide:row-span-3 wide:row-start-1 wide:max-w-[calc(var(--screen)-9rem)]">{board}</div>
        <div className="flex shrink-0 flex-col gap-3 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] wide:col-start-2 wide:row-start-2 wide:p-0">{children}</div>
      </div>
      {below && <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] wide:col-start-2 wide:row-start-3 wide:p-0">{below}</div>}
    </div>
  );
}
