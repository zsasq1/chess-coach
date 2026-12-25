"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { loadThreats, THREAT_STEPS, type Threat } from "@/data/threats";
import type { SquareArrow } from "@/lib/coach/facts";
import { LESSON_GOAL, streak } from "@/lib/game/levels";
import { useSettings } from "@/lib/game/settings";
import { NO_THREATS, solveThreat, suggestThreats, type ThreatsProgress } from "@/lib/training/threats";
import { useProgress } from "@/lib/training/useProgress";
import { openView, useViewTop } from "@/lib/view";
import { CoachBubble } from "../CoachBubble";
import { LazyBoard } from "../LazyBoard";
import { RunStrip } from "../levels/RunStrip";
import { Stairs } from "../levels/Stairs";
import { useFile } from "../levels/useFile";
import { Loading, PageBody, Problem } from "../Page";
import { preloadBoard } from "../preloadBoard";
import { ThreatBoard } from "./ThreatBoard";

const TITLE = "Что задумал соперник?";
const EXAMPLE: { fen: string; arrows: SquareArrow[] } = {
  fen: "rnb1k1nr/pppp1ppp/8/2b1p3/4P2q/P1N5/1PPP1PPP/R1BQKBNR w KQkq - 1 4",
  arrows: [{ from: "h4", to: "f2", kind: "threat" }],
};

/** Тренажёр устроен как урок: выбор ступени, подход, итог. Ступень записана в адресе: ?step=3. */
export const ThreatsScreen = () => <Suspense><Screen /></Suspense>;

function Screen() {
  const { progress, save, problem } = useProgress<ThreatsProgress>("threats", NO_THREATS);
  const view = useSearchParams().get("step");
  const param = Number(view);
  useViewTop(view);
  useEffect(() => void preloadBoard(), []);

  if (progress && Number.isInteger(param) && param >= 1 && param <= THREAT_STEPS.length) {
    const step = param - 1;
    return <Practice key={step} step={step} solved={progress.solved[step] ?? []} onSolved={(id) => void save((now) => solveThreat(now, step, id))} problem={problem} />;
  }
  return (
    <PageBody title={TITLE} back={{ href: "/lessons", label: "Все уроки" }}>
      {problem && <Problem text={problem} />}
      {view && !progress ? <Loading /> : <Intro progress={progress} />}
    </PageBody>
  );
}

/** Расстановка та же, что во вступлении к уроку. */
function Intro({ progress }: { progress: ThreatsProgress | null }) {
  const coachName = useSettings((state) => state.coachName);
  const [picked, setPicked] = useState<number | null>(null);
  const counts = THREAT_STEPS.map((_, step) => progress?.solved[step]?.length ?? 0);
  const step = picked ?? suggestThreats(counts);
  return (
    <div className="cascade grid grid-cols-[1.4fr_1fr] gap-4 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] wide:grid-rows-[auto_1fr_auto] wide:gap-x-8">
      <div className="col-span-2 wide:col-span-1 wide:col-start-2">
        <CoachBubble mood="calm" name={coachName}>
          <div className="flex flex-col gap-2 text-[0.9375rem] leading-snug wide:text-base">
            <p>Партию часто решает угроза, которую не заметили. Перед ходом спроси себя: что сделает соперник, если ему не мешать?</p>
            <p>Покажи мою угрозу, а потом ответь на неё.</p>
          </div>
        </CoachBubble>
      </div>
      <div className="overflow-hidden rounded-md wide:col-start-1 wide:row-span-2 wide:row-start-1 wide:max-w-[calc(var(--screen)-12rem)]">
        <LazyBoard id="lesson" fen={EXAMPLE.fen} orientation="w" movable={null} arrows={EXAMPLE.arrows} />
      </div>
      <p className="self-center text-[0.9375rem] leading-snug text-muted wide:col-start-1 wide:row-start-3 wide:self-start wide:text-base">
        Ферзь вышел на h4. Если не заметить зачем, он возьмёт на f2, и это мат.
      </p>
      <div className="contents wide:col-start-2 wide:row-start-2 wide:flex wide:flex-col wide:gap-4">
        <div className="col-span-2 [animation:none]"><Stairs solved={counts} selected={step} suited={null} onPick={setPicked} names={THREAT_STEPS} /></div>
        {/* На маленьком экране кнопка видна сразу, не дожидаясь прокрутки. */}
        <div className="sticky bottom-0 col-span-2 -mx-4 animate-appear [--i:5] -my-3 bg-linear-to-t from-ground from-70% to-transparent px-4 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] wide:static wide:m-0 wide:bg-none wide:p-0">
          <button type="button" className="btn btn-go btn-big w-full wide:min-h-13 wide:text-lg" disabled={!progress} onClick={() => openView(`?step=${step + 1}`)}>
            {counts[step] > 0 ? "Продолжить" : "Начать"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Practice({ step, solved, onSolved, problem }: { step: number; solved: string[]; onSolved: (id: string) => void; problem: string | null }) {
  const coachName = useSettings((state) => state.coachName);
  const { data: threats, failed } = useFile(loadThreats, step);
  // Решённая позиция, пока ученик не нажал «Дальше».
  const [held, setHeld] = useState<Threat | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [marks, setMarks] = useState<boolean[]>([]);
  const [reached, setReached] = useState(false);
  const page = {
    // Полное название вместе со ступенью в шапку телефона не помещается.
    title: "Угрозы",
    back: { href: "/lessons/threats", label: TITLE },
    aside: <span className="text-muted">Ступень {step + 1}</span>,
  };
  if (!threats) {
    return (
      <PageBody {...page}>
        {failed ? <Problem text="Позиции не загрузились. Проверь интернет." onRetry={() => location.reload()} /> : <Loading />}
      </PageBody>
    );
  }

  const count = threats.filter(({ id }) => solved.includes(id)).length;
  const done = Math.min(count, LESSON_GOAL);
  const strip = <RunStrip marks={Array(done).fill(true)} total={LESSON_GOAL} label={`Решено ${done} из ${LESSON_GOAL}`} />;
  // Идём от простых к трудным; позиции с ошибкой возвращаются в конце.
  const threat = held ?? threats.find(({ id }) => !solved.includes(id) && !skipped.includes(id));

  function finish(first: boolean) {
    setHeld(threat!);
    setMarks([...marks, first]);
    if (!first) return setSkipped([...skipped, threat!.id]);
    onSolved(threat!.id);
    if (count + 1 === LESSON_GOAL) setReached(true);
  }

  if (!threat || (!held && reached)) {
    const complete = count >= LESSON_GOAL;
    const next = complete && step + 1 < THREAT_STEPS.length;
    return (
      <PageBody {...page}>
        <div className="cascade flex max-w-xl flex-col gap-4">
          <CoachBubble mood={complete ? "champion" : "calm"} name={coachName}>
            <p className="animate-appear">
              {!complete
                ? "Остались только позиции, где была ошибка. Попробуй их ещё раз."
                : next
                  ? `Ступень ${step + 1} пройдена! Дальше угрозы труднее.`
                  : "Последняя ступень пройдена. Теперь мне трудно тебя подловить!"}
            </p>
          </CoachBubble>
          {strip}
          {next && <Link href={`/lessons/threats?step=${step + 2}`} className="btn btn-go btn-big wide:min-h-13 wide:text-lg">Ступень {step + 2}</Link>}
          {threat ? (
            <button type="button" className="btn btn-big wide:min-h-13" onClick={() => setReached(false)}>Ещё позиции этой ступени</button>
          ) : (
            skipped.length > 0 && (
              <button type="button" className={`btn btn-big wide:min-h-13 ${complete ? "" : "btn-go wide:text-lg"}`} onClick={() => { setSkipped([]); setReached(false); }}>
                Решить позиции с ошибками
              </button>
            )
          )}
          <Link href="/lessons" className="btn btn-big wide:min-h-13">Все уроки</Link>
        </div>
      </PageBody>
    );
  }

  const inRow = held ? streak(marks) : 0;
  return (
    <PageBody {...page} fit>
      <ThreatBoard threat={threat} onFinish={finish} onNext={() => setHeld(null)} mood={inRow > 0 && inRow % 3 === 0 ? "good_move" : "calm"} strip={strip} note={problem} />
    </PageBody>
  );
}
