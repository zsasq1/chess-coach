import "server-only";
import { DEFAULT_BUDGET, DEFAULT_MODEL } from "./coach/ai";

export const env = {
  get databaseUrl() {
    return process.env.DATABASE_URL || null;
  },
  get password() {
    return process.env.APP_PASSWORD || null;
  },
  get sessionSecret() {
    return process.env.SESSION_SECRET || null;
  },
  get deepseekKey() {
    return process.env.DEEPSEEK_API_KEY || null;
  },
  get model() {
    return process.env.DEEPSEEK_MODEL || DEFAULT_MODEL;
  },
  get dailyBudget() {
    const value = Number(process.env.AI_DAILY_BUDGET_USD);
    return Number.isFinite(value) && process.env.AI_DAILY_BUDGET_USD ? value : DEFAULT_BUDGET;
  },
  get production() {
    return process.env.NODE_ENV === "production";
  },
};
