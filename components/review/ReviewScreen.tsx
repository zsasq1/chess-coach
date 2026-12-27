"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { loadBook } from "@/lib/chess/openings";
import { api } from "@/lib/client";
import type { ReviewSummary } from "@/lib/coach/schema";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import { arrive } from "@/lib/friends/archive";
import { gradeForReport } from "@/lib/friends/grading";
import { useTable } from "@/lib/friends/table";
import { gradeGame, ungraded } from "@/lib/game/grade";
import { buildReport } from "@/lib/game/report";
import { ownSummary, reviewInput } from "@/lib/game/review";
import { saveGame } from "@/lib/game/save";
import type { SkillProgress } from "@/lib/game/skills";
import { useBotGame, useGame } from "@/lib/game/store";
import type { SavedGame } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { openView, useViewTop } from "@/lib/view";
import { SettingsSheet } from "../GameSettings";
import { Loading, Problem } from "../Page";
import { preloadBoard } from "../preloadBoard";
import { Analysis } from "./Analysis";
import { Grading } from "./Grading";
import { Report } from "./Report";
import { ReviewHeader } from "./ReviewHeader";
import { SkillsSheet } from "./SkillsSheet";
import { Walk } from "./Walk";

const TITLE = "Отчёт о партии";

/** Партия с другом кончилась только что и ещё сохраняется: ждём её, а не говорим, что такой партии нет. */
async function loadGame(path: string, init: RequestInit): Promise<SavedGame> {
  try {
    return await api<SavedGame>(path, init);
  } catch (error) {
    if (init.signal?.aborted || !(await arrive(path.split("/").at(-1)!))) throw error;
    return api<SavedGame>(path, init);
  }
}

export function ReviewScreen() {
  const id = useSearchParams().get("id") ?? "";
  const { data: game, error, reload } = useData(`/api/games/${id || "not-found"}`, loadGame);
  useEffect(() => void preloadBoard(), []);
  if (error) return <Blank><Problem text={error} onRetry={reload} /></Blank>;
  if (!game) return <Blank><Loading /></Blank>;
  if (game.moves.length === 0) return <Blank><p>В этой партии нет ходов.</p></Blank>;
  return <Graded key={game.id} game={game} />;
}

/** Отчёта ещё нет или не будет. Шапка та же, чтобы ничего не прыгало, когда он откроется. */
const Blank = ({ children }: { children: ReactNode }) => (
  <>
    <ReviewHeader title={TITLE} close />
    <div className="mx-auto max-w-xl px-4 pt-3">{children}</div>
  </>
);

/** Сначала все ходы получают оценку, потом открывается отчёт. */
function Graded({ game: saved }: { game: SavedGame }) {
  const [game, setGame] = useState(saved);
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(() => ungraded(saved).length === 0);

  useEffect(() => {
    if (done || failed) return;
    const stop = new AbortController();
    (async () => {
      if (game.friend) {
        // Большую часть ходов фон оценил ещё во время партии. Сохраняет он тоже сам.
        const graded = await gradeForReport(game, { signal: stop.signal, onProgress: setShare });
        if (stop.signal.aborted) return;
        setGame(graded);
        return setDone(true);
      }
      const moves = await gradeGame(game, { engine: getEngine(), book: await loadBook(), signal: stop.signal, onProgress: setShare });
      if (stop.signal.aborted) return;
      // Точность в списке партий должна совпадать с отчётом.
      const graded = { ...game, moves, accuracy: buildReport({ ...game, moves }).accuracy.player };
      setGame(graded);
      setDone(true);
      // Не сохранилось — отчёт всё равно открыт, в следующий раз ходы посчитаются заново.
      await saveGame(graded).catch((error: Error) => console.error(error));
    })().catch((error: unknown) => {
      if (stop.signal.aborted) return;
      console.error(error);
      setFailed(true);
    });
    return () => stop.abort();
  }, [game, done, failed]);

  if (done) return <Review game={game} />;
  if (failed) {
    return (
      <Blank>
        <Problem
          text="Шахматный движок остановился, и отчёт не готов."
          onRetry={() => {
            resetEngine();
            setFailed(false);
          }}
        />
      </Blank>
    );
  }
  return (
    <>
      <ReviewHeader title={TITLE} close />
      <Grading share={share} />
    </>
  );
}

type View = "report" | "moves" | "analysis";

function Review({ game }: { game: SavedGame }) {
  const router = useRouter();
  const params = useSearchParams();
  const view = (params.get("view") ?? "report") as View;
  const report = useMemo(() => buildReport(game), [game]);
  const [index, setIndex] = useState(0);
  const [settings, setSettings] = useState(false);
  const [skills, setSkills] = useState<{ open: boolean; focus: string | null }>({ open: false, focus: null });
  const [progress, setProgress] = useState<SkillProgress | null>(null);
  // Таблица и лицо живут здесь: после разбора таблица остаётся раскрытой, а эмоция не играет второй раз.
  const [all, setAll] = useState(false);
  const [mood, setMood] = useState(report.mood);
  const [written, setWritten] = useState<ReviewSummary | null>(game.summary);
  const [advice, setAdvice] = useState<ReviewSummary | null>(() => game.summary ?? (game.outcome ? null : ownSummary(game)));

  useEffect(() => {
    const points: Record<string, number> = {};
    for (const { skill } of report.skills) points[skill] = (points[skill] ?? 0) + 1;
    // За одну партию очки начисляются один раз, поэтому неоконченную не засчитываем: в ней ещё будут ходы.
    api<SkillProgress>("/api/skills", game.outcome ? { json: { gameId: game.id, points } } : undefined)
      .then(setProgress)
      .catch((error: Error) => console.error(error));
  }, [game, report]);

  useEffect(() => {
    if (game.summary || !game.outcome) return;
    let active = true;
    api<{ summary: ReviewSummary | null }>("/api/coach/review", { json: reviewInput(game) })
      .then(async ({ summary }) => {
        if (!active) return;
        setWritten(summary);
        setAdvice(summary ?? ownSummary(game));
        if (summary) await saveGame({ ...game, summary });
      })
      .catch(() => active && setAdvice((current) => current ?? ownSummary(game)));
    return () => {
      active = false;
    };
  }, [game]);

  // Экраны отчёта — разные адреса: кнопка «назад» браузера и жест на телефоне работают как обычно.
  const steps = useRef(0);
  useEffect(() => {
    const onBack = () => { steps.current = Math.max(0, steps.current - 1); };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);
  const open = useCallback(
    (to: View) => {
      steps.current++;
      setMood("calm");
      openView(`?id=${game.id}${to === "report" ? "" : `&view=${to}`}`);
    },
    [game.id],
  );
  useViewTop(view);
  const back = useCallback(() => {
    if (steps.current > 0) window.history.back();
    else window.history.replaceState(null, "", `?id=${game.id}`);
  }, [game.id]);
  const openMove = useCallback(
    (to: number) => {
      setIndex(to);
      setSkills((current) => ({ ...current, open: false }));
      if (view !== "moves") open("moves");
    },
    [open, view],
  );
  const startNew = useCallback(() => {
    // Законченная партия ещё в памяти: без этого вместо новой открылась бы она.
    if (game.friend) {
      const table = useTable.getState();
      if (table.game?.over) table.leave();
      return router.push("/friends");
    }
    const { phase, leave } = (game.bot ? useBotGame : useGame).getState();
    if (phase === "over") leave();
    router.push(game.bot ? "/bots" : "/");
  }, [router, game.bot, game.friend]);
  const showSkills = useCallback((focus: string | null) => setSkills({ open: true, focus }), []);

  return (
    <>
      <ReviewHeader
        title={view === "analysis" ? "Анализ" : TITLE}
        {...(view === "report" ? { close: true } : { onBack: back })}
        onAnalyse={view === "analysis" ? undefined : () => open("analysis")}
        onSettings={() => setSettings(true)}
      />
      {view === "report" && (
        <Report
          game={game} report={report} mood={mood} thought={written?.good ?? report.headline} advice={advice}
          all={all} onAll={setAll} onOpen={openMove} onSkills={showSkills} onNew={startNew}
        />
      )}
      {view === "moves" && <Walk game={game} report={report} index={index} onIndex={setIndex} onSkills={showSkills} onDone={back} />}
      {view === "analysis" && <Analysis key={index} game={game} index={index} />}
      <SettingsSheet open={settings} onClose={() => setSettings(false)} opener="settings-button" />
      <SkillsSheet open={skills.open} onClose={() => setSkills((current) => ({ ...current, open: false }))} report={report} game={game} progress={progress} focus={skills.focus} onOpen={openMove} />
    </>
  );
}
