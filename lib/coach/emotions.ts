import { isBad, type MoveClass } from "../engine/classify";

/**
 * Эмоции тренера и кадр, на котором анимация останавливается.
 * Длительности кадров лежат в emotion-times.json, картинки — в public/coach.
 */
export const HOLD = {
  hello: 4,
  good_move: 2,
  wink: 3,
  laugh: 5,
  brilliant: 4,
  thinking: 3,
  trap: 3,
  idea: 2,
  secret: 2,
  focus: 4,
  check: 4,
  blunder: 2,
  warning: 2,
  sigh: 3,
  facepalm: 5,
  cry: 4,
  embarrassed: 2,
  confused: 2,
  victory: 2,
  checkmate: 2,
  champion: 2,
  love: 4,
  hint: 2,
} as const;

export type Emotion = keyof typeof HOLD;
export const EMOTION_NAMES = Object.keys(HOLD) as Emotion[];

/** Лица, которые бывают во время партии: их загружаем заранее. */
export const GAME_EMOTIONS = [
  "blunder", "warning", "sigh", "good_move", "facepalm", "check", "hint", "brilliant", "cry",
  "champion", "victory", "checkmate", "love", "focus", "embarrassed",
] as const satisfies readonly Emotion[];

/** Лица, которые бывают в конце партии, см. outcomeMood. */
export const END_EMOTIONS = ["champion", "victory", "checkmate", "love", "focus"] as const satisfies readonly Emotion[];

/** В партиях, сыгранных до появления анимаций, записаны happy и worried. */
export const MOODS = [...EMOTION_NAMES, "calm", "happy", "worried"] as const;
export type Mood = (typeof MOODS)[number];

/** null — спокойное лицо без анимации. */
export function emotionOf(mood: Mood): Emotion | null {
  if (mood === "calm") return null;
  if (mood === "happy") return "good_move";
  if (mood === "worried") return "warning";
  return mood;
}

/** Тренер остановил партию из-за ошибки. Он добрый: удивляется и предостерегает, но не злится. */
export function mistakeMood(cls: MoveClass): Mood {
  return cls === "blunder" ? "blunder" : cls === "miss" ? "sigh" : "warning";
}

type Turn = {
  /** Оценка хода ученика. Нет — тренер ходит первым или партия продолжается. */
  cls?: MoveClass;
  /** Фигура, которую ученик забрал этим ходом. */
  captured?: string;
  /** Это размен: тренер взял на том же поле до или после. */
  traded?: boolean;
  /** Ученик дал шах. */
  playerChecks?: boolean;
};

/** Лицо к реплике о ходе ученика. Обычный ход, даже лучший, — не повод: тренер остаётся спокойным. */
export function turnMood({ cls, captured, traded, playerChecks }: Turn): Mood {
  if (cls === "brilliant") return "brilliant";
  if (cls === undefined || cls === "inaccuracy" || isBad(cls)) return "calm";
  // Тренер — ещё и соперник: потерянную фигуру ему жалко.
  if (captured === "q" && !traded) return "cry";
  if (captured && captured !== "p" && !traded) return "facepalm";
  if (cls === "great") return "good_move";
  return playerChecks && !traded ? "check" : "calm";
}

/** Столько спокойных реплик проходит между двумя эмоциями. */
export const REST = 5;

/** Не даёт лицу меняться часто. recent — лица прошлых реплик, последняя в конце. */
export function seldom(mood: Mood, recent: Mood[]): Mood {
  if (mood === "brilliant" || mood === "cry") return mood;
  return recent.slice(-REST).some(emotionOf) ? "calm" : mood;
}

/** Лицо в конце партии. byMate — партия закончилась матом. */
export function outcomeMood(outcome: "win" | "loss" | "draw", byMate: boolean): Mood {
  if (outcome === "win") return byMate ? "champion" : "victory";
  if (outcome === "loss") return byMate ? "checkmate" : "love";
  return "focus";
}
