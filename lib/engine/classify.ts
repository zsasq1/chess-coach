export type MoveClass =
  | "brilliant"
  | "great"
  | "tricky"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "forced"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: "Блестящий ход",
  great: "Замечательный ход",
  tricky: "Сложный ход",
  best: "Лучший ход",
  excellent: "Отличный ход",
  good: "Хороший ход",
  book: "Книжный ход",
  forced: "Единственный ход",
  inaccuracy: "Неточность",
  mistake: "Ошибка",
  miss: "Упущенный шанс",
  blunder: "Зевок",
};

/** С такой потери тренер останавливает партию и предлагает вернуть ход. */
export const PAUSE_LOSS = 0.1;
export const BLUNDER_LOSS = 0.2;

export type ClassifyInput = {
  /** Шансы игрока при лучшем ходе и после сделанного. */
  before: number;
  after: number;
  isBest: boolean;
  /** Шансы при втором по силе ходе; null, если ход один. */
  secondBest: number | null;
  legalMoves: number;
  inBook: boolean;
  isSacrifice: boolean;
  isRecapture: boolean;
  /** Ход трудно найти: при беглом взгляде он кажется слабым. */
  isHard?: boolean;
  /** Сколько шансов отдал соперник предыдущим ходом. */
  opponentLoss: number;
  /** Ход отдал или не взял фигуру либо пропустил мат, хотя на шансах это уже не видно. */
  careless?: boolean;
};

export function moveLoss(input: Pick<ClassifyInput, "before" | "after" | "isBest">): number {
  return input.isBest ? 0 : Math.max(0, input.before - input.after);
}

export function classifyMove(input: ClassifyInput): MoveClass {
  const loss = moveLoss(input);
  if (input.legalMoves === 1) return "forced";
  if (input.inBook && loss < PAUSE_LOSS) return "book";
  if (input.careless && !input.isBest && loss < PAUSE_LOSS) return "inaccuracy";

  // Другой ход тоже выигрывал легко: тогда ничего особенного в этом нет.
  const other = input.isBest ? input.secondBest : input.before;
  const alreadyWinning = other !== null && other >= 0.93;
  if (input.isSacrifice && loss < 0.02 && input.after >= 0.5 && !alreadyWinning) return "brilliant";
  if (
    input.isBest &&
    !input.isRecapture &&
    !alreadyWinning &&
    input.secondBest !== null &&
    input.before - input.secondBest >= 0.15
  ) {
    return "great";
  }

  if (input.isHard && loss < 0.02 && !input.isRecapture && !alreadyWinning) return "tricky";
  if (input.isBest) return "best";
  if (loss < 0.02) return "excellent";
  if (loss < 0.05) return "good";
  if (loss < PAUSE_LOSS) return "inaccuracy";
  const missedChance = input.opponentLoss >= PAUSE_LOSS && input.before >= 0.65 && input.after >= 0.35;
  if (missedChance) return "miss";
  return loss < BLUNDER_LOSS ? "mistake" : "blunder";
}

export const isBad = (cls: MoveClass): boolean => cls === "mistake" || cls === "miss" || cls === "blunder";
