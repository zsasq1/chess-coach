"use client";

import { Chess } from "chess.js";
import type { CSSProperties } from "react";
import { COURSES, coverMoves, type OpeningCourse } from "@/data/openings";
import { IntentLink } from "./IntentLink";
import { MiniBoard } from "./MiniBoard";
import { PageBody } from "./Page";

function position(course: OpeningCourse): string {
  const chess = new Chess();
  for (const san of coverMoves(course)) chess.move(san);
  return chess.fen();
}

/** after: сколько строк каскада стоит выше. */
function Group({ title, courses, after = 0 }: { title: string; courses: OpeningCourse[]; after?: number }) {
  return (
    <section className="mb-8" style={{ "--after": after, "--i": after } as CSSProperties}>
      <h2 className="mb-2 animate-appear text-xl font-bold">{title}</h2>
      <ul className="cascade grid gap-x-8 gap-y-1 wide:grid-cols-2">
        {courses.map((course) => (
          <li key={course.id}>
            <IntentLink href={`/openings/${course.id}`} className="-mx-2 flex items-center gap-4 rounded-lg p-2 hover:bg-raised">
              <MiniBoard fen={position(course)} orientation={course.side} className="w-28 shrink-0" />
              <span>
                <span className="block text-lg font-bold">{course.name}</span>
                <span className="block text-muted">{course.short}</span>
              </span>
            </IntentLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

const GROUPS = [
  { title: "Играем белыми", courses: COURSES.filter((c) => c.side === "w" && !c.gambit) },
  { title: "Играем чёрными", courses: COURSES.filter((c) => c.side === "b" && !c.gambit) },
  { title: "Гамбиты белыми", courses: COURSES.filter((c) => c.side === "w" && c.gambit) },
  { title: "Гамбиты чёрными", courses: COURSES.filter((c) => c.side === "b" && c.gambit) },
];

export function OpeningsScreen() {
  return (
    <PageBody title="Дебюты">
      {GROUPS.map((group, i) => <Group key={group.title} {...group} after={i * 3} />)}
    </PageBody>
  );
}
