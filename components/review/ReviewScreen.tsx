"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadBook } from "@/lib/chess/openings";
import { api } from "@/lib/client";
import type { ReviewSummary } from "@/lib/coach/schema";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import { gradeGame, ungraded } from "@/lib/game/grade";
import { buildReport } from "@/lib/game/report";
import { ownSummary, reviewInput } from "@/lib/game/review";
import type { SavedGame } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { SettingsSheet } from "../GameSettings";
import { Loading, PageBody, Problem } from "../Page";
import { Analysis } from "./Analysis";
import { Grading } from "./Grading";
import { Report } from "./Report";
import { ReviewHeader } from "./ReviewHeader";
import { SkillsSheet } from "./SkillsSheet";
import { Walk } from "./Walk";

const TITLE = "Отчёт о партии";

export function ReviewScreen() {
  const id = useSearchParams().get("id") ?? "";
  const { data: game, error, reload } = useData<SavedGame>(`/api/games/${id || "not-found"}`);
  if (error) return <PageBody title={TITLE}><Problem text={error} onRetry={reload} /></PageBody>;
  if (!game) return <PageBody title={TITLE}><Loading /></PageBody>;
  if (game.moves.length === 0) return <PageBody title={TITLE}><p>В этой партии нет ходов.</p></PageBody>;
  return <Graded key={game.id} game={game} />;
}

function save({ id, updatedAt, summary, ...game }: SavedGame): Promise<unknown> {
  // Только поля партии: сервер возвращает и служебные, а лишние он не примет.
  void updatedAt;
  const { playerColor, level, startFen, moves, chat, outcome, reason, opening, accuracy } = game;
  return api(`/api/games/${id}`, {
    method: "PUT",
    json: { playerColor, level, startFen, moves, chat, outcome, reason, opening, accuracy, ...(summary && { summary }) },
  });
}

/** Сначала все ходы получают оценку, потом открывается отчёт. */
function Graded({ game: saved }: { game: SavedGame }) {
  const [game, setGame] = useState(saved);
  const [share, setShare] = useState(0);
  const [failed, setFailed] = useState(false);
  const ready = ungraded(game).length === 0;

  useEffect(() => {
    if (ready || failed) return;
    const stop = new AbortController();
    (async () => {
      const moves = await gradeGame(game, { engine: getEngine(), book: await loadBook(), signal: stop.signal, onProgress: setShare });
      if (stop.signal.aborted) return;
      setGame({ ...game, moves });
      // Не сохранилось — отчёт всё равно открыт, в следующий раз ходы посчитаются заново.
      await save({ ...game, moves }).catch((error: Error) => console.error(error));
    })().catch((error: unknown) => {
      if (stop.signal.aborted) return;
      console.error(error);
      setFailed(true);
    });
    return () => stop.abort();
  }, [game, ready, failed]);

  if (ready) return <Review game={game} />;
  return (
    <>
      <ReviewHeader title={TITLE} close />
      {failed ? (
        <div className="p-4">
          <Problem
            text="Шахматный движок остановился, и отчёт не готов."
            onRetry={() => {
              resetEngine();
              setFailed(false);
            }}
          />
        </div>
      ) : (
        <Grading share={share} />
      )}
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
  const [summary, setSummary] = useState<ReviewSummary | null>(game.summary);

  useEffect(() => {
    if (game.summary || !game.outcome) return;
    let active = true;
    api<{ summary: ReviewSummary | null }>("/api/coach/review", { json: reviewInput(game) })
      .then(async ({ summary: written }) => {
        if (!active) return;
        setSummary(written ?? ownSummary(game));
        if (written) await save({ ...game, summary: written });
      })
      .catch(() => active && setSummary((current) => current ?? ownSummary(game)));
    return () => {
      active = false;
    };
  }, [game]);

  // Экраны отчёта — разные адреса: кнопка «назад» браузера и жест на телефоне работают как обычно.
  const steps = useRef(0);
  const open = useCallback(
    (to: View) => {
      steps.current++;
      router.push(`/review?id=${game.id}${to === "report" ? "" : `&view=${to}`}`);
    },
    [router, game.id],
  );
  const back = useCallback(() => {
    if (steps.current > 0) {
      steps.current--;
      router.back();
    } else {
      router.replace(`/review?id=${game.id}`);
    }
  }, [router, game.id]);
  const openMove = useCallback(
    (to: number) => {
      setIndex(to);
      setSkills((current) => ({ ...current, open: false }));
      if (view !== "moves") open("moves");
    },
    [open, view],
  );
  const showSkills = useCallback((focus: string | null) => setSkills({ open: true, focus }), []);

  return (
    <>
      <ReviewHeader
        title={view === "analysis" ? "Анализ" : TITLE}
        {...(view === "report" ? { close: true } : { onBack: back })}
        onAnalyse={view === "analysis" ? undefined : () => open("analysis")}
        onSettings={() => setSettings(true)}
      />
      {view === "report" && <Report game={game} report={report} summary={summary} onOpen={openMove} onSkills={showSkills} />}
      {view === "moves" && <Walk game={game} report={report} index={index} onIndex={setIndex} onSkills={showSkills} onDone={back} />}
      {view === "analysis" && <Analysis key={index} game={game} index={index} />}
      <SettingsSheet open={settings} onClose={() => setSettings(false)} opener="settings-button" />
      <SkillsSheet open={skills.open} onClose={() => setSkills((current) => ({ ...current, open: false }))} report={report} game={game} focus={skills.focus} onOpen={openMove} />
    </>
  );
}
