import { score } from "@/lib/game/levels";

/** Подход одной полосой под доской: зелёное — решено сразу, короткое жёлтое — со второй попытки. */
export function RunStrip({ marks, total, label }: { marks: boolean[]; total: number; label?: string }) {
  return (
    <div
      role="img"
      aria-label={label ?? `Сделано ${marks.length} из ${total}, с первой попытки ${score(marks)}`}
      data-testid="run-strip"
      className="flex h-2 items-end gap-1 px-1 wide:px-0"
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`flex-1 rounded-full transition-[height,background-color] duration-500 ease-soft ${
            marks[i] ? "h-2 bg-go" : marks[i] === false ? "h-1 bg-brass" : i === marks.length ? "h-2 bg-muted/60" : "h-2 bg-raised"
          }`}
        />
      ))}
    </div>
  );
}
