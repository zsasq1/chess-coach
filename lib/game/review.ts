import { Chess } from "chess.js";
import { botOf } from "../bots";
import { moveFromUci, parseUci, spokenMove } from "../chess/notation";
import { moveMotifs } from "../chess/tactics";
import { moveNotes } from "../coach/facts";
import type { ReviewRequest, ReviewSummary } from "../coach/schema";
import { CLASS_LABEL, isBad, type MoveClass } from "../engine/classify";
import type { MoveRecord, SavedGame } from "./types";

export type Moment = {
  index: number;
  moveNumber: number;
  /** Позиция перед ходом. */
  fen: string;
  move: MoveRecord;
  spoken: string;
  notes: string[];
};

type Moves = Pick<SavedGame, "moves" | "startFen">;

/** Играл не сам тренер, а бот или друг. Такую партию тренер видел со стороны и о сопернике не говорит «я». */
export const coachWatched = (game: Pick<SavedGame, "bot" | "friend">): boolean => Boolean(game.bot || game.friend);

/** Номер последней реплики тренера: в ней причина конца и главная мысль о партии. */
export const CLOSING = "closing";
/** Главная мысль, которую тренер уже сказал в конце партии: в отчёте она та же. */
export function saidHeadline({ chat, reason }: Pick<SavedGame, "chat" | "reason">): string | null {
  const said = chat.find(({ id }) => id === CLOSING)?.text;
  return reason && said?.startsWith(`${reason} `) ? said.slice(reason.length + 1) : null;
}

/** Полная партия с историей: нужна для троекратного повторения. */
export function replay({ startFen, moves }: Moves): Chess {
  const chess = new Chess(startFen);
  for (const move of moves) chess.move(parseUci(move.uci));
  return chess;
}

export const fenBefore = (game: Moves, index: number): string => (index === 0 ? game.startFen : game.moves[index - 1].fen);

function momentAt(game: Moves, index: number): Moment {
  const move = game.moves[index];
  const fen = fenBefore(game, index);
  const played = moveFromUci(fen, move.uci)!;
  return {
    index,
    moveNumber: Number(fen.split(" ")[5]) || 1,
    fen,
    move,
    spoken: spokenMove(played),
    notes: move.notes ?? moveNotes(moveMotifs(fen, move.uci)!),
  };
}

/** До пяти самых дорогих ошибок в порядке партии. */
export function keyMoments(game: Moves, limit = 5): Moment[] {
  return game.moves
    .map((move, index) => ({ move, index }))
    .filter(({ move }) => move.by === "player" && move.cls && isBad(move.cls))
    .sort((a, b) => (b.move.loss ?? 0) - (a.move.loss ?? 0))
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map(({ index }) => momentAt(game, index));
}

export function classCounts(moves: MoveRecord[]): Partial<Record<MoveClass, number>> {
  const counts: Partial<Record<MoveClass, number>> = {};
  for (const move of moves) if (move.by === "player" && move.cls) counts[move.cls] = (counts[move.cls] ?? 0) + 1;
  return counts;
}

const GOOD: MoveClass[] = ["brilliant", "great", "best"];
/** По двум-трём ходам хвалить рано. */
const ENOUGH = 5;

/** В партии нет ни одной серьёзной ошибки ученика. */
function calmWords({ outcome, friend, playerColor, moves }: SavedGame, total: number): string {
  if (!outcome) return "Серьёзных ошибок пока нет.";
  if (total < ENOUGH) return "Партия вышла короткой, серьёзных ошибок в ней нет.";
  const { white } = moves.at(-1)!;
  if (outcome === "loss" && friend && (playerColor === "w" ? white : 1 - white) >= 0.45) return "Серьёзных ошибок не было: партию решили не ходы.";
  return outcome === "loss" ? "Одной решающей ошибки не было: перевес уходил понемногу." : "Серьёзных ошибок не было. Отличная работа!";
}

/** Итог без ИИ: собирается из самих ходов. */
export function ownSummary(game: SavedGame): ReviewSummary {
  const counts = classCounts(game.moves);
  const strong = GOOD.reduce((sum, cls) => sum + (counts[cls] ?? 0), 0);
  const total = game.moves.filter((move) => move.by === "player" && move.cls).length;
  if (total === 0) {
    const nothing = "Разбирать пока нечего: в этой партии нет твоих ходов.";
    return { good: nothing, mistake: nothing, practice: "Сыграй хотя бы несколько ходов, и здесь появится совет." };
  }
  const moments = keyMoments(game);
  const worst = [...moments].sort((a, b) => (b.move.loss ?? 0) - (a.move.loss ?? 0))[0];
  const notes = moments.flatMap((moment) => moment.notes).join(" ");
  const practice = /мат в/.test(notes)
    ? `Проверяй шахи: свои и ${coachWatched(game) ? "соперника" : "мои"}. В уроках тебе помогут темы «Мат в 1 ход» и «Слабая последняя горизонталь».`
    : /вилк/.test(notes)
      ? "Потренируй вилки: это поможет и ставить их, и замечать заранее."
      : /Откроется линия/.test(notes)
        ? "Следи за линиями, которые открываются после хода. Поможет урок «Вскрытое нападение»."
      : /в ферзи/.test(notes)
        ? "Потренируй проходные пешки в уроке «Пешечный эндшпиль»."
      : /под бо|без защиты|забрать|забира[ею]|выигра/.test(notes)
        ? "Перед каждым ходом проверяй, что останется без защиты. Начни с урока «Висящие фигуры»."
        : /не вышл|в центре/.test(notes)
          ? "В начале партии выводи новую фигуру каждым ходом и раньше делай рокировку. Загляни в раздел «Дебюты»."
          : "Реши несколько задач на вилки и связки, чтобы быстрее замечать тактику.";
  return {
    good: strong
      ? `Лучших ходов: ${strong} из ${total}. Это хорошая основа, продолжай в том же духе.`
      : "Партия сыграна до конца, и теперь понятно, над чем работать.",
    mistake: worst
      ? `Главный момент: ход ${worst.moveNumber}, ${worst.spoken}. ${worst.notes[0] ?? ""}`.trim()
      : calmWords(game, total),
    practice,
  };
}

export function reviewInput(game: SavedGame): ReviewRequest {
  const moments = keyMoments(game);
  const counts = Object.fromEntries(
    Object.entries(classCounts(game.moves)).map(([cls, n]) => [CLASS_LABEL[cls as MoveClass], n]),
  );
  return {
    outcome: game.outcome ?? "draw",
    reason: game.reason ?? "",
    playerColor: game.playerColor,
    ...(game.bot && { bot: true }),
    // Имя друга ИИ ни к чему.
    ...(game.friend && { friend: true }),
    opening: game.opening,
    accuracy: game.accuracy,
    counts,
    moments: moments.map((moment) => ({
      moveNumber: moment.moveNumber,
      move: moment.spoken,
      label: CLASS_LABEL[moment.move.cls!],
      notes: moment.notes.slice(0, 6),
    })),
    fens: moments.flatMap((moment) => [moment.fen, moment.move.fen]).slice(0, 16).concat(moments.length ? [] : [game.startFen]),
  };
}

/** Имя соперника-бота. Партия могла остаться от бота, которого больше нет. */
export const rivalName = (bot: string): string => botOf(bot)?.name ?? "Бот";
/** Имя бота или друга. null — играл тренер, а его имя хранят настройки. */
export const rivalOf = ({ bot, friend }: Pick<SavedGame, "bot" | "friend">): string | null => friend?.name ?? (bot ? rivalName(bot) : null);

export const OUTCOME_LABEL = { win: "Победа", loss: "Поражение", draw: "Ничья" } as const;
