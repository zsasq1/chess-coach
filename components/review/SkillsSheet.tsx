"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Report } from "@/lib/game/report";
import { SKILL_CATEGORY, skillOf, SKILLS, type Skill, type SkillCategory, type SkillProgress } from "@/lib/game/skills";
import type { SavedGame } from "@/lib/game/types";
import { Icon } from "../icons";
import { MiniBoard } from "../MiniBoard";
import { Sheet } from "../Sheet";
import { moveName } from "./moveName";

/** Значок очка навыка. */
export function SkillStar({ className = "size-6" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-[#3f8ed0] shadow-[0_1px_0_rgb(0_0_0/0.28)] ${className}`}>
      <Icon name="star" className="size-[78%] fill-white stroke-none" />
    </span>
  );
}

/** Доска с примером: стрелка показывает ход, в котором виден навык. */
function Example({ example: { fen, uci }, className }: { example: Skill["example"]; className: string }) {
  const side = fen.split(" ")[1] as "w" | "b";
  const at = (square: string) => {
    const [file, rank] = [square.charCodeAt(0) - 97, Number(square[1]) - 1];
    return side === "w" ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
  };
  const [[x1, y1], [x2, y2]] = [at(uci.slice(0, 2)), at(uci.slice(2, 4))];
  const length = Math.hypot(x2 - x1, y2 - y1);
  return (
    <div className={`relative ${className}`}>
      <MiniBoard fen={fen} orientation={side} />
      <svg viewBox="0 0 8 8" className="absolute inset-0 size-full" aria-hidden="true">
        <path
          d={`M.25-.12H${length - 0.45}V-.33L${length} 0L${length - 0.45} .33V.12H.25z`}
          transform={`translate(${x1} ${y1}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})`}
          fill="#7cc04f"
          opacity="0.92"
        />
      </svg>
    </div>
  );
}

/** Полоска очков. points — null, пока прогресс не загружен. */
function Points({ skill, points }: { skill: Skill; points: number | null }) {
  const done = points !== null && points >= skill.goal;
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-raised">
      <span
        className={`block h-full rounded-full transition-[translate] duration-500 ease-soft ${done ? "bg-go" : "bg-[#3f8ed0]"}`}
        style={{ translate: `${Math.min(1, (points ?? 0) / skill.goal) * 100 - 100}% 0` }}
      />
    </span>
  );
}

function Score({ skill, points }: { skill: Skill; points: number | null }) {
  if (points === null) return null;
  return points >= skill.goal ? (
    <span className="flex items-center gap-1 text-sm font-semibold text-go"><Icon name="check" className="size-4" /> освоено</span>
  ) : (
    <span className="text-sm text-muted tabular-nums">{points} из {skill.goal}</span>
  );
}

function Card({ skill }: { skill: Skill }) {
  return (
    <div className="flex items-center gap-4">
      <Example example={skill.example} className="w-36 shrink-0 wide:w-40" />
      <p>{skill.text}</p>
    </div>
  );
}

function Row({ skill, points }: { skill: Skill; points: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} className="block w-full cursor-pointer py-3" onClick={() => setOpen(!open)}>
        <span className="mb-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-left font-semibold">{skill.title}</span>
          <Score skill={skill} points={points} />
          <Icon name="down" className={`size-4 shrink-0 text-muted transition-[rotate] duration-320 ease-soft ${open ? "rotate-180" : ""}`} />
        </span>
        <Points skill={skill} points={points} />
      </button>
      <div
        inert={!open}
        // Карточка, раскрытая у нижнего края окна, сама въезжает в него.
        onTransitionEnd={(event) => open && event.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" })}
        className={`grid transition-[grid-template-rows,opacity,filter] duration-320 ease-soft ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0 blur-xs"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-1 pb-4"><Card skill={skill} /></div>
        </div>
      </div>
    </li>
  );
}

const Group = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => (
  <section>
    <h3 className="mb-1 flex items-baseline justify-between gap-3 text-lg font-bold">
      {title}
      {note && <span className="text-sm font-normal text-muted">{note}</span>}
    </h3>
    {children}
  </section>
);

type Props = {
  report: Report;
  game: SavedGame;
  /** null — очки не загрузились. */
  progress: SkillProgress | null;
  /** Навык, на который нажали: его карточка открыта сразу. */
  focus: string | null;
  /** Перейти к ходу партии. */
  onOpen: (index: number) => void;
};

function Content({ report, game, progress, focus, onOpen }: Props) {
  // Окно открывают разные кнопки. Пока содержимое рисуется впервые, фокус ещё на нажатой: окно заберёт его позже.
  const [opener] = useState(() => {
    const button = document.activeElement as HTMLElement;
    return { button, focusVisible: button.matches(":focus-visible") };
  });
  useEffect(
    () => () => opener.button.focus({ preventScroll: true, focusVisible: opener.focusVisible } as FocusOptions),
    [opener],
  );

  const points = (skill: Skill) => progress && (progress.points[skill.id] ?? 0);
  const shown = focus && skillOf(focus);
  return (
    <div className="cascade flex flex-col gap-6 p-4 wide:px-6">
      {shown && (
        <section className="flex flex-col gap-3 rounded-xl bg-panel p-4" data-testid="skill-card">
          <div className="flex items-center gap-2.5">
            <SkillStar />
            <h3 className="min-w-0 flex-1 text-lg font-bold">{shown.title}</h3>
            <Score skill={shown} points={points(shown)} />
          </div>
          <Card skill={shown} />
          <Points skill={shown} points={points(shown)} />
        </section>
      )}

      <Group title="В этой партии" note={report.skills.length > 0 && <b className="text-[#58a6e8]">+{report.skills.length}</b>}>
        {report.skills.length === 0 && <p className="text-muted">Очков пока нет. Их приносят хорошие ходы, в которых виден навык из списка ниже.</p>}
        <ul className="divide-y divide-line/60">
          {report.skills.map(({ skill, index }) => (
            <li key={index}>
              <button type="button" className="flex min-h-14 w-full cursor-pointer items-center gap-3 text-left" onClick={() => onOpen(index)}>
                <SkillStar />
                <span className="max-w-[60%] grow shrink-0 font-semibold">{skillOf(skill).title}</span>
                <span className="min-w-0 py-1 text-right text-balance text-muted">{moveName(game, index)}</span>
                <Icon name="next" className="size-4 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      </Group>

      {(Object.keys(SKILL_CATEGORY) as SkillCategory[]).map((category) => {
        const skills = SKILLS.filter((skill) => skill.category === category);
        const done = skills.filter((skill) => (points(skill) ?? 0) >= skill.goal).length;
        return skills.length > 0 && (
          <Group key={category} title={SKILL_CATEGORY[category]} note={progress && `освоено ${done} из ${skills.length}`}>
            <ul className="divide-y divide-line/60">
              {skills.map((skill) => <Row key={skill.id} skill={skill} points={points(skill)} />)}
            </ul>
          </Group>
        );
      })}
    </div>
  );
}

/** Окно навыков: что показано в этой партии и сколько очков набрано за все. */
export function SkillsSheet({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Навыки" id="skills" opener="skills-button">
      <Content {...props} />
    </Sheet>
  );
}
