"use client";

import { Chess } from "chess.js";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { OpeningCourse, OpeningLine } from "@/data/openings";
import { spokenMove, tryMove } from "@/lib/chess/notation";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { PageBody } from "./Page";

export function OpeningScreen({ course }: { course: OpeningCourse }) {
  const [lineId, setLineId] = useState(course.lines[0].id);
  const [run, setRun] = useState(0);
  const line = course.lines.find((l) => l.id === lineId)!;
  return (
    <PageBody title={course.name} back={{ href: "/openings", label: "Все дебюты" }}>
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Вариант">
        {course.lines.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={l.id === lineId}
            className="btn aria-pressed:bg-paper aria-pressed:text-paper-ink"
            onClick={() => {
              setLineId(l.id);
              setRun(run + 1);
            }}
          >
            {l.name}
          </button>
        ))}
      </div>
      <LineTrainer key={`${lineId}${run}`} course={course} line={line} onRestart={() => setRun(run + 1)} />
    </PageBody>
  );
}

function LineTrainer({ course, line, onRestart }: { course: OpeningCourse; line: OpeningLine; onRestart: () => void }) {
  const router = useRouter();
  const { coachName, level } = useSettings();
  const phase = useGame((state) => state.phase);
  const [step, setStep] = useState(0);
  const [wrong, setWrong] = useState(false);
  const [asking, setAsking] = useState(false);

  const moves = useMemo(() => {
    const chess = new Chess();
    return line.moves.map(({ san, note }) => {
      const { from, to, color, after } = chess.move(san);
      return { san, note, from, to, color, after };
    });
  }, [line]);
  const fen = step === 0 ? new Chess().fen() : moves[step - 1].after;
  const next = moves[step];
  const done = !next;
  const mine = next?.color === course.side;

  // Ходы соперника делаются сами.
  useEffect(() => {
    if (done || mine) return;
    const timer = setTimeout(() => setStep((s) => s + 1), step === 0 ? 700 : 900);
    return () => clearTimeout(timer);
  }, [done, mine, step]);

  const previous = moves.slice(0, step).findLast((m) => m.color === course.side);
  const spokenNext = next ? spokenMove(tryMove(new Chess(fen), next.san)!) : "";
  const text = done
    ? "Готово, это основная расстановка! Повтори вариант ещё раз или сыграй со мной с этой позиции."
    : wrong
      ? `В этом варианте лучше другой ход: ${spokenNext}. ${next.note ?? ""}`
      : mine
        ? `Твой ход: ${spokenNext}. ${next.note ?? ""}`
        : (previous?.note ?? "Смотри, как начинает соперник.");

  function startGame() {
    unlockVoice();
    useGame.getState().start({ color: course.side, level, startFen: fen });
    router.push("/");
  }

  const inGame = phase !== "setup" && phase !== "loading" && phase !== "over";
  return (
    <div className="grid grid-cols-1 gap-4 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] wide:gap-6">
      <div className="mx-auto w-full max-w-[min(100%,calc(var(--screen)-13rem))] wide:max-w-[calc(var(--screen)-14rem)]">
        <LazyBoard
          id="opening"
          fen={fen}
          orientation={course.side}
          movable={mine ? course.side : null}
          onMove={(from, to) => {
            const right = next?.from === from && next.to === to;
            setWrong(!right);
            if (right) setStep(step + 1);
            return right;
          }}
          lastMove={step > 0 ? moves[step - 1] : null}
          arrows={mine ? [{ from: next.from, to: next.to, kind: "hint" }] : []}
        />
      </div>
      <div className="flex flex-col gap-4">
        <CoachBubble mood={done ? "victory" : wrong ? "confused" : "idea"} name={coachName}>
          <p>{text}</p>
        </CoachBubble>
        <progress className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-raised [&::-webkit-progress-value]:bg-go" max={moves.length} value={step} aria-label="Пройдено ходов" />
        {done && !asking && (
          <button type="button" className="btn btn-go min-h-12 text-lg" onClick={() => (inGame ? setAsking(true) : startGame())}>
            Играть с этой позиции
          </button>
        )}
        {asking && (
          <div className="rounded-lg bg-raised p-3">
            <p className="mb-2">У тебя есть незаконченная партия. Начать новую и оставить её?</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-go" onClick={startGame}>Начать новую</button>
              <button type="button" className="btn" onClick={() => setAsking(false)}>Отмена</button>
            </div>
          </div>
        )}
        {step > 0 && (
          <button type="button" className="btn" onClick={onRestart}><Icon name="undo" /> Начать вариант сначала</button>
        )}
        <div className="mt-2">
          <h2 className="mb-1 text-lg font-bold">Главные идеи</h2>
          {course.ideas.map((idea) => <p key={idea} className="mb-2 text-muted">{idea}</p>)}
        </div>
      </div>
    </div>
  );
}
