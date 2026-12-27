import { plural } from "@/lib/chess/pieces";
import type { SavedGame } from "@/lib/game/types";

type Row = Pick<SavedGame, "id" | "outcome" | "accuracy" | "bot" | "friend">;

/** Столько партий сервер присылает за раз: если их ровно столько, раньше были ещё. */
const LIMIT = 60;
/** По одной-двум партиям о точности судить рано. */
const ENOUGH = 3;

const RESULTS: { outcome: SavedGame["outcome"]; forms: [string, string, string]; tone: string }[] = [
  { outcome: "win", forms: ["победа", "победы", "побед"], tone: "text-go" },
  { outcome: "draw", forms: ["ничья", "ничьи", "ничьих"], tone: "text-brass" },
  { outcome: "loss", forms: ["поражение", "поражения", "поражений"], tone: "text-alarm" },
];

const count = (games: Row[], outcome: SavedGame["outcome"]) => games.filter((game) => game.outcome === outcome).length;

/**
 * Сводка над списком партий. games — от новых к старым.
 * Силу тренера ученик выбирает под себя, а боты и друзья бывают и вдвое слабее, и втрое сильнее: победы считаем отдельно.
 * Точность общая: она говорит о ходах самого ученика.
 */
export function GamesStats({ games }: { games: Row[] }) {
  const finished = games.filter((game) => game.outcome);
  const rivals = [
    { label: "С тренером", list: finished.filter((game) => !game.bot && !game.friend) },
    { label: "С ботами", list: finished.filter((game) => game.bot) },
    { label: "С друзьями", list: finished.filter((game) => game.friend) },
  ].filter(({ list }) => list.length > 0);
  const recent = finished.flatMap(({ accuracy }) => (accuracy === null ? [] : [Math.round(accuracy)])).slice(0, 10).reverse();
  if (finished.length === 0) return null;
  const average = Math.round(recent.reduce((sum, value) => sum + value, 0) / recent.length);
  return (
    <section aria-label="Статистика" className="mb-4 grid animate-appear gap-4 rounded-xl bg-panel p-4 wide:mb-6 wide:grid-cols-2 wide:gap-8 wide:p-5">
      <div className="flex flex-col justify-between gap-2">
        <h2 className="font-bold">
          {games.length < LIMIT ? "Всего" : "Последние"} {finished.length} {plural(finished.length, "партия", "партии", "партий")}
        </h2>
        {rivals.length > 1 ? (
          <table className="w-full text-left leading-tight">
            <thead className="text-sm text-muted tiny:text-xs">
              <tr>
                <td />
                {RESULTS.map(({ outcome, forms }) => <th key={outcome} scope="col" className="pr-2 font-normal last:pr-0">{forms[1]}</th>)}
              </tr>
            </thead>
            <tbody className="text-2xl font-extrabold tabular-nums">
              {rivals.map(({ label, list }) => (
                <tr key={label}>
                  <th scope="row" className="py-0.5 pr-2 text-base font-semibold whitespace-nowrap tiny:text-sm">{label}</th>
                  {RESULTS.map(({ outcome, tone }) => <td key={outcome} className={tone}>{count(list, outcome)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ul className="grid grid-cols-3">
            {RESULTS.map(({ outcome, forms, tone }) => {
              const n = count(finished, outcome);
              return (
                <li key={outcome}>
                  <span className={`block text-3xl leading-tight font-extrabold tabular-nums ${tone}`}>{n}</span>
                  <span className="text-sm text-muted">{plural(n, ...forms)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {recent.length >= ENOUGH && (
        <div className="grid grid-cols-[auto_1fr] items-end gap-x-5 border-t border-line/60 pt-4 wide:border-t-0 wide:border-l wide:pt-0 wide:pl-8">
          <p className="flex flex-col">
            <span className="font-bold">Точность</span>
            <span className="mt-2 text-3xl leading-tight font-extrabold tabular-nums">{average}%</span>
            <span className="text-sm text-muted">в среднем за {recent.length} {plural(recent.length, "партию", "партии", "партий")}</span>
          </p>
          <Trend values={recent} />
        </div>
      )}
    </section>
  );
}

/** Точность от партии к партии, последняя — справа. */
function Trend({ values }: { values: number[] }) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  // Разброс в пару процентов не должен выглядеть скачком во весь график.
  const span = Math.max(20, high - low);
  const middle = (low + high) / 2;
  const x = (i: number) => (i / (values.length - 1)) * 100;
  const y = (value: number) => 50 - ((value - middle) / span) * 100;
  return (
    <div role="img" aria-label={`Точность по партиям, от старых к новым: ${values.map((value) => `${value}%`).join(", ")}`} className="h-20 py-2 pr-11 pl-1.5">
      <div className="relative size-full">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <polyline
            points={values.map((value, i) => `${x(i)},${y(value)}`).join(" ")}
            fill="none" stroke="var(--color-go)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"
          />
        </svg>
        {values.map((value, i) => (
          <span
            key={i}
            title={`${value}%`}
            className={`absolute -translate-1/2 rounded-full bg-go ring-2 ring-panel ${i === values.length - 1 ? "size-3" : "size-2"}`}
            style={{ left: `${x(i)}%`, top: `${y(value)}%` }}
          />
        ))}
        <span className="absolute left-full ml-3 -translate-y-1/2 text-sm font-bold tabular-nums" style={{ top: `${y(values.at(-1)!)}%` }}>{values.at(-1)}%</span>
      </div>
    </div>
  );
}
