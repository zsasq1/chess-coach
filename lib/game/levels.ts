/** Разряды, уровни и подходы в разделе «Задачи». Только правила: без экрана и без хранения. */

export type Rank = { name: string; short: string; from: number; to: number };

/** Рейтинги — по шкале задач Lichess. */
export const RANKS: Rank[] = [
  { name: "Новичок", short: "Нов", from: 600, to: 800 },
  { name: "Четвёртый разряд", short: "4", from: 800, to: 1000 },
  { name: "Третий разряд", short: "3", from: 1000, to: 1200 },
  { name: "Второй разряд", short: "2", from: 1200, to: 1450 },
  { name: "Первый разряд", short: "1", from: 1450, to: 1700 },
  { name: "Кандидат в мастера", short: "КМС", from: 1700, to: 1950 },
  { name: "Мастер", short: "М", from: 1950, to: 2200 },
  { name: "Гроссмейстер", short: "ГМ", from: 2200, to: 2600 },
];

export const RANK_LEVELS = 5;
export const LAST_LEVEL = RANKS.length * RANK_LEVELS - 1;
export const RUN_LENGTH = 10;
export const PASS_SCORE = 8;

/** Уровни идут подряд через все разряды: 0…39. */
export const rankOf = (level: number): number => Math.floor(level / RANK_LEVELS);
/** Номер внутри разряда: 1…5. */
export const stepOf = (level: number): number => (level % RANK_LEVELS) + 1;

export function levelRange(level: number): { from: number; to: number } {
  const { from, to } = RANKS[rankOf(level)];
  const width = (to - from) / RANK_LEVELS;
  return { from: from + width * (stepOf(level) - 1), to: from + width * stepOf(level) };
}

export function levelForRating(rating: number): number {
  let level = 0;
  while (level < LAST_LEVEL && levelRange(level + 1).from <= rating) level++;
  return level;
}

/** Подход: десять задач одного уровня. marks — решена ли задача с первой попытки. */
export type Run = {
  level: number;
  ids: string[];
  marks: boolean[];
  /** В текущей задаче уже была ошибка или подсказка: перезагрузка страницы её не прощает. */
  missed?: boolean;
  /** Уровень пройден впервые. */
  firstPass?: boolean;
};

export type LevelTest = { ids: string[]; answers: boolean[] };

export type Progress = {
  /** Уровень уже подобран, или подбор пропущен. */
  started: boolean;
  /** Где стоит пешка: этот уровень предлагается решать. */
  level: number;
  /** Самый высокий открытый уровень. */
  open: number;
  /** Рейтинг по итогам подбора. */
  placed: number | null;
  /** Лучший результат на каждом уровне: сколько задач из десяти. */
  best: Record<string, number>;
  /** Решённые с первой попытки. Недавние в конце. */
  solved: Record<string, string[]>;
  run: Run | null;
  test: LevelTest | null;
  /** Задачи из прошлых подборов: в новом подборе они не повторяются. */
  tested: string[];
};

export const NEW_PROGRESS: Progress = {
  started: false, level: 0, open: 0, placed: null, best: {}, solved: {}, run: null, test: null, tested: [],
};

export const restore = (saved: Partial<Progress> | null): Progress => ({ ...NEW_PROGRESS, ...saved });

export const score = (marks: boolean[]): number => marks.filter(Boolean).length;
export const isPassed = (progress: Progress, level: number): boolean => (progress.best[level] ?? 0) >= PASS_SCORE;

/** Награда за уровень — фигура, в которую могла бы превратиться пешка. */
export type Award = { piece: "N" | "R" | "Q"; name: string };
const AWARDS: Award[] = [
  { piece: "N", name: "Конь" },
  { piece: "R", name: "Ладья" },
  { piece: "Q", name: "Ферзь" },
];
export const awardFor = (points: number): Award | null => AWARDS[points - PASS_SCORE] ?? null;

/** Десять задач подхода: сначала нерешённые, потом решённые давно. */
export function pickRun(pool: string[], solved: string[] = []): string[] {
  const fresh = pool.filter((id) => !solved.includes(id));
  return [...fresh, ...solved.filter((id) => pool.includes(id))].slice(0, RUN_LENGTH);
}

export const isFinished = (run: Run): boolean => run.marks.length >= RUN_LENGTH;

/** Прерванный подход продолжается; если его нет или задачи сменились — начинается новый. */
export function currentRun({ run, level, solved }: Progress, pool: string[]): Run {
  if (run && run.level === level && !isFinished(run) && run.ids.every((id) => pool.includes(id))) return run;
  return { level, ids: pickRun(pool, solved[level]), marks: [] };
}

/** Сколько задач сделано в прерванном подходе на этом уровне. */
export const unfinished = ({ run }: Progress, level: number): number =>
  run?.level === level && !isFinished(run) ? run.marks.length : 0;

/** Куда встаёт пешка после уровня: ближайший открытый и ещё не пройденный. */
function levelAfter(progress: Progress, level: number): number {
  for (let next = level + 1; next <= progress.open; next++) if (!isPassed(progress, next)) return next;
  return progress.open;
}

export const miss = (progress: Progress, run: Run): Progress => ({ ...progress, run: { ...run, missed: true } });

export function answer(progress: Progress, run: Run, first: boolean): Progress {
  const { level } = run;
  const id = run.ids[run.marks.length];
  const right = first && !run.missed;
  const marks = [...run.marks, right];
  const next: Progress = { ...progress, started: true, level, run: { level, ids: run.ids, marks } };
  if (right) next.solved = { ...progress.solved, [level]: [...(progress.solved[level] ?? []).filter((old) => old !== id), id] };
  if (marks.length < RUN_LENGTH) return next;

  const points = score(marks);
  next.best = { ...progress.best, [level]: Math.max(points, progress.best[level] ?? 0) };
  if (points < PASS_SCORE) return next;
  next.run!.firstPass = !isPassed(progress, level);
  next.open = Math.max(progress.open, Math.min(level + 1, LAST_LEVEL));
  next.level = levelAfter(next, level);
  return next;
}

/** Сколько последних задач подряд решено с первой попытки. */
export function streak(marks: boolean[]): number {
  const last = marks.lastIndexOf(false);
  return marks.length - 1 - last;
}

/** Пять подряд — уровень, похоже, лёгкий. Если он и так уже пройден, предлагать нечего. */
export const tooEasy = ({ level, marks }: Run): boolean =>
  streak(marks) >= 5 && score(marks) < PASS_SCORE && marks.length < RUN_LENGTH && level < LAST_LEVEL;

/** Встать на открытый уровень. Подход на другом уровне при этом заканчивается. */
export const goTo = (progress: Progress, level: number): Progress => ({
  ...progress,
  started: true,
  level: Math.min(level, progress.open),
  run: progress.run?.level === level && !isFinished(progress.run) ? progress.run : null,
});

/** «Слишком легко»: следующий уровень открывается, а этот остаётся непройденным. */
export function jumpUp(progress: Progress, from: number): Progress {
  const level = Math.min(from + 1, LAST_LEVEL);
  return goTo({ ...progress, open: Math.max(progress.open, level) }, level);
}

export const TEST_LENGTH = 8;
const TEST_START = 1100;
/** Шаги рейтинга: сначала крупные, чтобы быстро найти примерное место, потом мелкие. */
const TEST_STEPS = [350, 250, 200, 150, 120, 100, 80, 60];
/** Подбор находит рейтинг, где решается половина задач. Для прохода нужно 8 из 10, поэтому уровень берём чуть легче. */
const COMFORT = 150;
/** Без подбора открыты три первых разряда: третий начинается примерно там же, где и подбор. */
export const SKIP_LEVEL = 2 * RANK_LEVELS;

export const testRating = (answers: boolean[]): number =>
  answers.reduce((rating, right, i) => {
    const next = rating + (right ? TEST_STEPS[i] : -TEST_STEPS[i]);
    return Math.max(RANKS[0].from, Math.min(RANKS.at(-1)!.to, next));
  }, TEST_START);

export const placedLevel = (answers: boolean[]): number => levelForRating(testRating(answers) - COMFORT);

export const isTestDone = (test: LevelTest | null): test is LevelTest => test !== null && test.answers.length >= TEST_LENGTH;

/** Ближайшая по рейтингу задача, которой ещё не было. */
export function pickTest<P extends { id: string; rating: number }>(pool: P[], { test, tested }: Pick<Progress, "test" | "tested">): P {
  const target = testRating(test?.answers ?? []);
  const unused = pool.filter(({ id }) => !test?.ids.includes(id));
  const fresh = unused.filter(({ id }) => !tested.includes(id));
  return (fresh.length ? fresh : unused).reduce((best, p) => (Math.abs(p.rating - target) < Math.abs(best.rating - target) ? p : best));
}

export function answerTest(progress: Progress, id: string, right: boolean): Progress {
  const test = { ids: [...(progress.test?.ids ?? []), id], answers: [...(progress.test?.answers ?? []), right] };
  if (!isTestDone(test)) return { ...progress, test };
  const level = placedLevel(test.answers);
  return {
    ...progress, test, level,
    started: true,
    placed: testRating(test.answers),
    open: Math.max(progress.open, level),
    run: null,
    tested: [...progress.tested, ...test.ids],
  };
}

/** Начать без подбора. */
export const skipTest = (progress: Progress): Progress => goTo({ ...progress, open: Math.max(progress.open, SKIP_LEVEL), test: null }, SKIP_LEVEL);

/** Ступени сложности в уроках. Рейтинги — по той же шкале. */
export const LESSON_STEPS = [
  { from: 600, to: 850 },
  { from: 850, to: 1100 },
  { from: 1100, to: 1400 },
  { from: 1400, to: 1800 },
  { from: 1800, to: 2200 },
];
/** Столько задач ступени надо решить с первой попытки. */
export const LESSON_GOAL = 20;

export function lessonStep(rating: number): number {
  const step = LESSON_STEPS.findIndex(({ to }) => rating < to);
  return step === -1 ? LESSON_STEPS.length - 1 : step;
}

/** Сила ученика известна: был подбор или хотя бы один законченный подход. */
export const isPlaced = (progress: Progress | null): progress is Progress =>
  progress !== null && (progress.placed !== null || Object.keys(progress.best).length > 0);

/**
 * Какую ступень урока открыть: подходящую к уровню в «Задачах», а если уровень не подобран — вторую.
 * Если ученик ушёл выше сам, остаёмся там. Пройденные ступени пропускаем.
 */
export function suggestStep(progress: Progress | null, solvedPerStep: number[], lastSolved: number | null): number {
  const suited = isPlaced(progress) ? lessonStep(levelRange(progress.level).from) : 1;
  const start = Math.min(Math.max(suited, lastSolved ?? 0), solvedPerStep.length - 1);
  const open = solvedPerStep.findIndex((solved, step) => step >= start && solved < LESSON_GOAL);
  return open === -1 ? start : open;
}
