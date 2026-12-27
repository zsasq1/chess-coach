import { Captured } from "../Captured";
import type { Color, Person } from "@/lib/friends/protocol";
import { Clock } from "./Clock";
import { PersonFace } from "./PersonFace";

/** Строка игрока у доски: портрет, ник, рейтинг, взятые фигуры и часы. Высоту задаёт --bar: доска от содержимого не двигается. */
export function PlayerBar({ person, rating, color, me, fens, left, at, running, away = false, className = "" }: {
  person: Person;
  rating: number;
  color: Color;
  /** Мой цвет. */
  me: Color;
  fens: string[];
  left: number;
  at: number;
  running: boolean;
  away?: boolean;
  className?: string;
}) {
  const mine = color === me;
  return (
    <div data-testid={mine ? "my-bar" : "rival-bar"} className={`flex h-(--bar) items-center gap-2.5 px-4 wide:h-14 wide:px-5 ${className}`}>
      <PersonFace person={person} className={`h-full shrink-0 overflow-hidden rounded-lg transition-opacity duration-300 ${away ? "opacity-40" : ""}`} />
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <p className="flex items-baseline gap-1.5 leading-tight">
          <span className="truncate font-bold">{person.name}</span>
          <span className="text-sm text-muted tabular-nums">({rating})</span>
        </p>
        <Captured fens={fens} player={me} from="друга" only={mine ? "won" : "lost"} className="flex" />
      </div>
      <Clock left={left} at={at} running={running} label={mine ? "Мои часы" : `Часы: ${person.name}`} />
    </div>
  );
}
