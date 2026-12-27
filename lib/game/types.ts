import type { MoveClass } from "../engine/classify";
import type { Mood } from "../coach/emotions";
import type { SquareArrow } from "../coach/facts";
import type { ReviewSummary } from "../coach/schema";
import type { TimeControl } from "../friends/protocol";
import type { Style } from "./styles";

/** Как ученик сходил сначала, до «Отменить». */
export type Attempt = { cls: MoveClass; loss: number; white: number };

export type MoveRecord = {
  uci: string;
  san: string;
  by: "player" | "coach";
  /** Позиция после хода. */
  fen: string;
  /** Шансы белых после хода, 0…1. */
  white: number;
  /** Оценка для шкалы: «1.3», «М4». */
  score: string;
  cls?: MoveClass;
  loss?: number;
  /** Лучший ход вместо сделанного. */
  best?: string;
  notes?: string[];
  /** Первая попытка на этом ходу, до «Отменить»: рейтинг партии считается по ней. */
  first?: Attempt;
  /** Ход сделан после подсказки, и о силе ученика он не говорит. */
  helped?: true;
  /** Ответ на ошибку: ученик ещё не решил, вернуть свой ход или играть дальше. */
  undecided?: boolean;
  /** Ход тренера, после которого он сказал, что позиция у ученика трудная. */
  hard?: boolean;
  /** Ход тренера: стрелки к нему. Без звука реплики нет, и после перезагрузки взять их больше негде. */
  arrows?: SquareArrow[];
};

export type ChatMessage = {
  id: string;
  from: "coach" | "player";
  text: string;
  mood?: Mood;
  /** Оценка хода, о котором эта реплика. */
  cls?: MoveClass;
  arrows?: SquareArrow[];
  /** Сколько ходов было на доске: по старой реплике видно, что она уже не о том. */
  at?: number;
  /** Ответ ученику: номер его вопроса. */
  answers?: string;
  /** Ответ не прошёл проверку: стоит посмотреть на доску самому. */
  unsure?: boolean;
};

/** Та же партия, ход в ход: оценки, посчитанные для одной записи, подходят и к другой. */
export const sameMoves = (a: Pick<MoveRecord, "uci">[], b: Pick<MoveRecord, "uci">[]): boolean => a.length === b.length && a.every(({ uci }, i) => uci === b[i].uci);

/** Друг, с которым сыграна партия. */
export type Rival = {
  id: string;
  name: string;
  /** Рейтинг самого игрока перед партией: от него отсчитывается рейтинг, на который сыграл друг. */
  myRating?: number;
  time?: TimeControl;
};

export type SavedGame = {
  id: string;
  playerColor: "w" | "b";
  level: number;
  /** Нет у партий, сыгранных до появления характеров: они обычные. */
  style?: Style;
  /** Партия с ботом: кто играл вместо тренера. */
  bot?: string | null;
  /** Партия с другом: кто играл вместо тренера. level тогда — рейтинг друга. */
  friend?: Rival | null;
  startFen: string;
  moves: MoveRecord[];
  chat: ChatMessage[];
  outcome: "win" | "loss" | "draw" | null;
  reason: string | null;
  opening: string | null;
  accuracy: number | null;
  summary: ReviewSummary | null;
  updatedAt?: string;
};

export type NewPuzzle = {
  gameId: string;
  fen: string;
  solution: string[];
  accepted: string[];
  played: string;
  note: string;
};

export type Puzzle = NewPuzzle & { id: number; stage: number; dueAt: string };

export type Settings = {
  coachName: string;
  voice: boolean;
  evalBar: boolean;
  arrows: boolean;
  badges: boolean;
  level: number;
  style: Style;
  /** Ходы заранее, пока ходит тренер. */
  premove: "off" | "one" | "many";
  /** Не показывать уровень тренера во время партии. */
  hideLevel: boolean;
  confirmMoves: boolean;
  /** Пешка сразу превращается в ферзя, без вопроса. */
  autoQueen: boolean;
  /** Точки на полях, куда может пойти фигура. */
  legalMoves: boolean;
  lastMove: boolean;
  fastAnimation: boolean;
  haptics: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  coachName: "Виктор",
  voice: true,
  evalBar: true,
  arrows: true,
  badges: true,
  level: 700,
  style: "normal",
  premove: "many",
  hideLevel: false,
  confirmMoves: false,
  autoQueen: false,
  legalMoves: true,
  lastMove: true,
  fastAnimation: false,
  haptics: true,
};
