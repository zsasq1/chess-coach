import type { MoveClass } from "../engine/classify";
import type { Report } from "./report";

/** От самого ценного к обычному и от худшего к безобидному. «Единственный ход» ни о чём не говорит. */
const GOOD: MoveClass[] = ["brilliant", "great", "tricky", "best", "excellent", "good", "book"];
const POOR: MoveClass[] = ["blunder", "miss", "mistake", "inaccuracy"];

export type Highlight = { cls: MoveClass; n: number };

/** Три плитки окна итога, всегда три: два хороших вида ходов ученика и один плохой. Чего в партии не было — с честным нулём. */
export function highlights({ counts: { player } }: Pick<Report, "counts">): Highlight[] {
  const had = (list: MoveClass[]) => list.filter((cls) => player[cls]);
  const good = [...new Set<MoveClass>([...had(GOOD), "best", "excellent"])].slice(0, 2);
  const [poor = "blunder"] = had(POOR);
  return [...good, poor].map((cls) => ({ cls, n: player[cls] ?? 0 }));
}
