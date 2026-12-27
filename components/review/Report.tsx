"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Mood } from "@/lib/coach/emotions";
import type { ReviewSummary } from "@/lib/coach/schema";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { REPORT_PHASE, type Report as ReportData, type ReportPhase, type Side } from "@/lib/game/report";
import { OUTCOME_LABEL, rivalOf } from "@/lib/game/review";
import { useSettings } from "@/lib/game/settings";
import type { SavedGame } from "@/lib/game/types";
import { CoachBubble } from "../CoachBubble";
import { Icon } from "../icons";
import { CLASS_ORDER, classColor, MoveBadge } from "../MoveBadge";
import { PieceImage } from "../PieceImage";
import { RivalFace } from "../RivalFace";
import { ReviewGraph } from "./ReviewGraph";
import { SkillStar } from "./SkillsSheet";

/** Обычные ходы: видны, когда таблица раскрыта. */
const QUIET: MoveClass[] = ["excellent", "good", "book", "forced", "inaccuracy"];
const className = (cls: MoveClass) => CLASS_LABEL[cls].replace(" ход", "");

/** Общая сетка всех строк: подпись, ученик, значок, соперник. */
const ROW = "grid grid-cols-[minmax(0,1fr)_5.25rem_2.25rem_5.25rem] items-center";

/** Строка, где у каждой стороны своя клетка. */
function Pair({ label, cell, middle, tall = "min-h-11 wide:min-h-8" }: { label: ReactNode; cell: (side: Side) => ReactNode; middle?: ReactNode; tall?: string }) {
  return (
    <div className={`${ROW} ${tall}`}>
      <span className="pr-1 leading-tight font-semibold">{label}</span>
      {cell("player")}
      <span className="justify-self-center">{middle}</span>
      {cell("coach")}
    </div>
  );
}

/** Главный экран отчёта. */
export function Report({
  game, report, mood, thought, advice, all, onAll, onOpen, onSkills, onNew,
}: {
  game: SavedGame;
  report: ReportData;
  mood: Mood;
  /** Короткая мысль тренера в облачке. */
  thought: string;
  /** null — DeepSeek ещё пишет. */
  advice: ReviewSummary | null;
  /** В таблице видны и обычные ходы. */
  all: boolean;
  onAll: (all: boolean) => void;
  /** Открыть разбор по ходам на этом ходе. */
  onOpen: (index: number) => void;
  /** Открыть окно навыков; focus — какой показать первым. */
  onSkills: (focus: string | null) => void;
  onNew: () => void;
}) {
  const { coachName } = useSettings();
  const names: Record<Side, string> = { player: "Ты", coach: rivalOf(game) ?? coachName };
  const winner: Side | null = game.outcome === "win" ? "player" : game.outcome === "loss" ? "coach" : null;

  const plate = (values: Record<Side, number | null>, digits: number) =>
    function Plate(side: Side) {
      const white = (side === "player") === (game.playerColor === "w");
      return (
        <span key={side} className={`grid h-12 place-items-center rounded-lg text-2xl font-extrabold tabular-nums wide:h-10 ${white ? "bg-paper text-paper-ink" : "bg-raised"}`}>
          {values[side]?.toFixed(digits) ?? "—"}
        </span>
      );
    };

  const count = (cls: MoveClass) =>
    function Count(side: Side) {
      const n = report.counts[side][cls] ?? 0;
      const look = "grid h-11 place-items-center rounded-lg text-2xl font-extrabold tabular-nums wide:h-8";
      return n ? (
        <button
          key={side}
          type="button"
          aria-label={`${names[side]}: ${CLASS_LABEL[cls].toLowerCase()}, ${n}. Открыть первый`}
          className={`${look} cursor-pointer hover:bg-raised active:bg-raised`}
          style={{ color: classColor(cls) }}
          onClick={() => onOpen(game.moves.findIndex((move) => move.by === side && move.cls === cls))}
        >
          {n}
        </button>
      ) : (
        <span key={side} className={look} style={{ color: classColor(cls) }}>0</span>
      );
    };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 px-4 pt-3 wide:grid wide:max-w-6xl wide:grid-cols-[1fr_1fr_27rem] wide:grid-rows-[auto_auto_auto_1fr] wide:gap-x-4 wide:px-8 wide:pt-0 wide:pb-6">
      <div className="cascade flex flex-col gap-4 wide:col-span-2">
        <CoachBubble mood={mood} name={coachName}>
          <p key={thought} className="animate-appear">{thought}</p>
        </CoachBubble>
        <ReviewGraph game={game} keys={report.keys} onOpen={onOpen} />
      </div>

      <div className="cascade divide-y divide-line/60 [--after:2] *:py-3 wide:col-start-3 wide:row-span-4 wide:row-start-1 wide:ml-4 wide:self-start wide:rounded-xl wide:bg-panel wide:px-5 wide:py-1.5 wide:*:py-2">
        <div className="flex flex-col gap-3 pt-0! wide:gap-2 wide:pt-2!">
          <Pair
            // Имя соперника бывает в две строки: портреты и подпись всё равно стоят на одной линии.
            tall="*:self-end"
            label={<span className="grid h-18 items-center wide:h-15">Игроки</span>}
            cell={(side) => (
              <span key={side} className="flex min-w-0 flex-col items-center gap-1.5 wide:gap-1">
                {/* Длинный ник мельче и переносится после «_» или «-», а не на последней букве. */}
                <span className={`line-clamp-2 w-26 text-center leading-tight font-semibold wrap-anywhere ${names[side].length > 10 ? "text-sm/tight" : ""}`}>{names[side].replace(/[-_]/g, "$&\u200b")}</span>
                <span className={`size-18 overflow-hidden rounded-xl border-3 bg-[#d8d6ce] wide:size-15 ${side === winner ? "border-go" : "border-panel wide:border-raised"}`}>
                  {side === "player" ? <PieceImage piece={`${game.playerColor}P`} /> : <RivalFace game={game} />}
                </span>
                {side === winner && <span className="sr-only">Победа</span>}
              </span>
            )}
          />
          <Pair label="Точность" cell={plate(report.accuracy, 1)} />
        </div>

        <div className="py-1.5!">
          <button type="button" id="skills-button" aria-haspopup="dialog" className={`${ROW} h-12 w-full cursor-pointer rounded-lg text-left hover:bg-raised wide:h-10`} onClick={() => onSkills(null)}>
            <span className="font-semibold">Навыки</span>
            <span className="text-center text-2xl font-extrabold text-[#58a6e8] tabular-nums">+{report.skills.length}</span>
            <SkillStar className="size-6.5 justify-self-center" />
            <Icon name="next" className="mr-1 size-5 justify-self-end text-muted" />
          </button>
        </div>

        <div className="pb-1! [animation:none]">
          <div id="move-classes" className="cascade [--after:4] [--step:0.3rem] [animation:none]">
            {CLASS_ORDER.map((cls) => {
              const hidden = !all && QUIET.includes(cls);
              return (
                <div key={cls} inert={hidden} className={`grid transition-[grid-template-rows,opacity,filter] duration-320 ease-soft ${hidden ? "grid-rows-[0fr] opacity-0 blur-xs" : "grid-rows-[1fr]"}`}>
                  <div className="min-h-0 overflow-hidden">
                    <Pair label={className(cls)} cell={count(cls)} middle={<MoveBadge cls={cls} size={26} />} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className={ROW}>
            <button
              type="button"
              aria-expanded={all}
              aria-controls="move-classes"
              aria-label={all ? "Скрыть обычные ходы" : "Показать все виды ходов"}
              className="col-start-2 grid h-11 cursor-pointer place-items-center rounded-lg text-muted hover:text-ink wide:h-7"
              onClick={() => onAll(!all)}
            >
              <Icon name="down" className={`size-5 transition-[rotate] duration-320 ease-soft ${all ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>

        <div>
          <Pair
            label={<>Рейтинг партии <span className="block text-sm font-normal text-muted">{report.retried ? "с учётом отмен" : "примерно"}</span></>}
            cell={plate(report.rating, 0)}
          />
        </div>

        <section className="pb-0! wide:pb-2!">
          <h2 className="pt-1 pb-2 text-center text-lg font-bold wide:pt-0 wide:pb-0.5">Подробнее</h2>
          {(Object.keys(REPORT_PHASE) as ReportPhase[]).map((phase) => (
            <Pair
              key={phase}
              label={REPORT_PHASE[phase]}
              cell={(side) => {
                const cls = report.phases[phase][side];
                return (
                  <span key={side} className="justify-self-center">
                    {cls ? <MoveBadge cls={cls} size={26} /> : <span className="text-muted"><span aria-hidden="true">—</span><span className="sr-only">мало ходов</span></span>}
                  </span>
                );
              }}
            />
          ))}
        </section>
      </div>

      <div className="flex animate-appear flex-col gap-4 [--i:3] wide:col-span-2">
        <section className="rounded-xl bg-panel p-4">
          <h2 className="mb-2 text-lg font-bold">Совет тренера</h2>
          {advice ? (
            <div className="flex animate-appear flex-col gap-2">
              <p>{advice.mistake}</p>
              <p>{advice.practice}</p>
            </div>
          ) : (
            <p role="status" className="text-muted">Обдумываю партию…</p>
          )}
        </section>
        <p className="text-center text-sm text-muted">
          {[game.outcome && OUTCOME_LABEL[game.outcome], game.reason?.replace(/\.$/, ""), game.opening].filter(Boolean).join(" · ")}
        </p>
        <Link href="/games" className="flex min-h-11 items-center justify-center gap-2.5 rounded-lg font-semibold text-muted hover:text-ink">
          <svg viewBox="0 0 20 18" className="h-4.5" fill="currentColor" aria-hidden="true">
            <rect y="10" width="4.5" height="8" rx="1.5" /><rect x="7.5" y="5" width="4.5" height="13" rx="1.5" /><rect x="15" width="4.5" height="18" rx="1.5" />
          </svg>
          Вся статистика
        </Link>
      </div>

      <button type="button" className="btn btn-big w-full animate-appear [--i:3]" onClick={onNew}>Новая партия</button>
      <div className="z-10 animate-appear filter-none! [--from-y:1.5rem] max-wide:sticky max-wide:bottom-0 max-wide:-mx-4 max-wide:bg-panel/90 max-wide:px-4 max-wide:pt-4 max-wide:pb-[calc(1rem+var(--safe-bottom))] max-wide:backdrop-blur-lg">
        <button type="button" className="btn btn-go btn-big w-full max-wide:text-xl" onClick={() => onOpen(0)}>Смотреть отчёт</button>
      </div>
    </div>
  );
}
