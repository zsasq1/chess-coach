/** Навыки — хорошие шахматные привычки. За ход, который показывает навык, даётся одно очко. */
export type SkillCategory = "basics" | "opening" | "tactics" | "strategy" | "endgame";

export const SKILL_CATEGORY: Record<SkillCategory, string> = {
  basics: "Основы",
  opening: "Дебют",
  tactics: "Тактика",
  strategy: "Стратегия",
  endgame: "Эндшпиль",
};

export type Skill = {
  id: string;
  category: SkillCategory;
  title: string;
  /** Что это такое и чем полезно, одно-два простых предложения. */
  text: string;
  /** Сколько очков нужно, чтобы освоить. */
  goal: number;
  /** Позиция и ход, на которых навык виден. */
  example: { fen: string; uci: string };
};

export const SKILLS: Skill[] = [
  {
    id: "develop", category: "opening", title: "Вывести фигуру", goal: 20,
    text: "В начале партии каждый ход выводит в игру новую фигуру.",
    example: { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", uci: "g1f3" },
  },
  {
    id: "castle", category: "opening", title: "Рокировка", goal: 5,
    text: "Король прячется за пешками, а ладья вступает в игру.",
    example: { fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", uci: "e1g1" },
  },
  {
    id: "fork", category: "tactics", title: "Вилка", goal: 5,
    text: "Одна фигура нападает сразу на две. Соперник успевает спасти только одну.",
    example: { fen: "r3k2r/ppp2ppp/8/3N4/8/8/PPP2PPP/4K2R w Kkq - 0 1", uci: "d5c7" },
  },
];

export const skillOf = (id: string): Skill => SKILLS.find((skill) => skill.id === id)!;

/** Сколько очков набрано за все партии. claimed — партии, которые уже посчитаны. */
export type SkillProgress = { points: Record<string, number>; claimed: string[] };

export type SkillClaim = { gameId: string; points: Record<string, number> };

/** Прибавляет очки за партию, если её ещё не считали. */
export function addPoints(progress: SkillProgress | null, claim?: SkillClaim): SkillProgress {
  const { points, claimed } = progress ?? { points: {}, claimed: [] };
  if (!claim || claimed.includes(claim.gameId)) return { points, claimed };
  const next = { ...points };
  for (const [skill, count] of Object.entries(claim.points)) next[skill] = (next[skill] ?? 0) + count;
  return { points: next, claimed: [...claimed, claim.gameId] };
}
