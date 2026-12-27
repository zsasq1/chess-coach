import { z } from "zod";
import { STYLES } from "../game/styles";

const short = z.string().max(400);
const fen = z.string().max(100).regex(/^[1-8pnbrqkPNBRQK/]+ [wb] [KQkq-]+ (?:-|[a-h][36]) \d+ \d+$/);

export const factsSchema = z.object({
  phase: z.enum(["opening", "middlegame", "endgame"]),
  moveNumber: z.number().int().min(1).max(500),
  playerColor: z.enum(["w", "b"]),
  opening: z.string().max(80).nullable(),
  board: z.string().max(700),
  evaluation: short,
  player: z
    .object({
      move: z.string().max(80),
      cls: z.enum(["brilliant", "great", "tricky", "best", "excellent", "good", "book", "forced", "inaccuracy", "mistake", "miss", "blunder"]),
      notes: z.array(short).max(12),
      better: z.string().max(80).nullable(),
    })
    .nullable(),
  coach: z.object({ move: z.string().max(80), notes: z.array(short).max(12), threat: short.nullable() }).nullable(),
  paused: z.boolean(),
  hard: z.boolean().optional(),
  style: z.enum(STYLES).optional(),
  secret: z.object({ piece: z.string().max(1), to: z.string().max(2) }).nullable(),
});

export const moveRequest = z.object({
  facts: factsSchema,
  fens: z.array(fen).min(1).max(4),
  /** Последние реплики тренера, чтобы он не повторялся. */
  recent: z.array(z.string().max(500)).max(3),
});

export const analyseArgs = z.object({
  move: z.string().max(12),
  position: z.enum(["current", "before_last_move"]),
});

export const chatRequest = z.object({
  question: z.string().trim().min(1).max(500),
  context: z.object({
    facts: factsSchema,
    fen,
    previousFen: fen.nullable(),
    history: z.string().max(4000),
    lines: z.array(z.string().max(300)).max(4),
    dialogue: z.array(z.object({ from: z.enum(["coach", "player"]), text: z.string().max(1500) })).max(8),
  }),
  /** Шаги с инструментом: ответ модели и результат анализа из браузера. */
  steps: z
    .array(
      z.object({
        reasoning: z.string().max(60_000),
        content: z.string().max(4000),
        calls: z.array(z.object({ id: z.string().max(100), args: z.string().max(500), result: z.string().max(1500) })).min(1).max(4),
      }),
    )
    .max(3),
});
export type ChatRequest = z.infer<typeof chatRequest>;

/** События, которые сервер присылает по одному в строке. */
export type ChatEvent =
  | { type: "text"; delta: string }
  | { type: "analyse"; reasoning: string; content: string; calls: { id: string; args: string }[] }
  | { type: "done" }
  | { type: "error"; message: string };

export const reviewRequest = z.object({
  outcome: z.enum(["win", "loss", "draw"]),
  reason: short,
  playerColor: z.enum(["w", "b"]),
  /** Соперником был бот, а не тренер. */
  bot: z.boolean().optional(),
  /** Соперником был друг ученика. */
  friend: z.boolean().optional(),
  opening: z.string().max(80).nullable(),
  accuracy: z.number().nullable(),
  counts: z.record(z.string(), z.number()),
  moments: z
    .array(z.object({ moveNumber: z.number(), move: z.string().max(80), label: z.string().max(40), notes: z.array(short).max(6) }))
    .max(8),
  fens: z.array(fen).max(16),
});
export type ReviewRequest = z.infer<typeof reviewRequest>;

export const reviewSummary = z.object({
  good: z.string().min(1).max(600),
  mistake: z.string().min(1).max(600),
  practice: z.string().min(1).max(600),
});
export type ReviewSummary = z.infer<typeof reviewSummary>;
