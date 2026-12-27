import { boolean, date, doublePrecision, integer, jsonb, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";
import type { ReviewSummary } from "../coach/schema";
import type { Progress } from "../game/levels";
import type { SkillProgress } from "../game/skills";
import type { Style } from "../game/styles";
import type { ChatMessage, MoveRecord, Rival } from "../game/types";

const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const games = pgTable("games", {
  id: text("id").primaryKey(),
  createdAt: now("created_at"),
  updatedAt: now("updated_at"),
  playerColor: text("player_color").$type<"w" | "b">().notNull(),
  level: integer("level").notNull(),
  style: text("style").$type<Style>().notNull().default("normal"),
  bot: text("bot"),
  friend: jsonb("friend").$type<Rival>(),
  startFen: text("start_fen").notNull(),
  moves: jsonb("moves").$type<MoveRecord[]>().notNull().default([]),
  chat: jsonb("chat").$type<ChatMessage[]>().notNull().default([]),
  outcome: text("outcome").$type<"win" | "loss" | "draw">(),
  reason: text("reason"),
  opening: text("opening"),
  accuracy: doublePrecision("accuracy"),
  summary: jsonb("summary").$type<ReviewSummary>(),
});

export const puzzles = pgTable("puzzles", {
  id: serial("id").primaryKey(),
  gameId: text("game_id").notNull(),
  fen: text("fen").notNull().unique(),
  solution: jsonb("solution").$type<string[]>().notNull(),
  /** Другие ходы, которые тоже засчитываются. */
  accepted: jsonb("accepted").$type<string[]>().notNull(),
  played: text("played").notNull(),
  note: text("note").notNull(),
  stage: integer("stage").notNull().default(0),
  solved: integer("solved").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  dueAt: now("due_at"),
  createdAt: now("created_at"),
});

export const lessonProgress = pgTable(
  "lesson_progress",
  {
    theme: text("theme").notNull(),
    puzzleId: text("puzzle_id").notNull(),
    solved: boolean("solved").notNull(),
    attempts: integer("attempts").notNull().default(1),
    updatedAt: now("updated_at"),
  },
  (table) => [primaryKey({ columns: [table.theme, table.puzzleId] })],
);

/** Очки навыков из отчётов о партиях: одна строка. */
export const skillProgress = pgTable("skill_progress", {
  id: integer("id").primaryKey(),
  data: jsonb("data").$type<SkillProgress>().notNull(),
});

/** Разряды и уровни в «Задачах»: одна строка на весь сайт, как и настройки. */
export const levelProgress = pgTable("level_progress", {
  id: integer("id").primaryKey(),
  data: jsonb("data").$type<Progress>().notNull(),
  updatedAt: now("updated_at"),
});

/** Тренажёры: у каждого своя строка со всем его прогрессом. */
export const trainingProgress = pgTable("training_progress", {
  id: text("id").primaryKey(),
  data: jsonb("data").$type<object>().notNull(),
});

export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
});

export const llmUsage = pgTable("llm_usage", {
  day: date("day").primaryKey(),
  cost: doublePrecision("cost").notNull().default(0),
  calls: integer("calls").notNull().default(0),
});

export const loginAttempts = pgTable("login_attempts", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull(),
  at: now("at"),
});
