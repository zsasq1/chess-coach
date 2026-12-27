import type { ReactNode } from "react";

/** Раскрывается по высоте. Закрытое содержимое недоступно и для клавиатуры. */
export function Fold({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  return (
    <div id={id} inert={!open} className="fold" data-open={open || undefined}>
      <div>{children}</div>
    </div>
  );
}
