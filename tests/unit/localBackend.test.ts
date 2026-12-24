import { describe, expect, it, vi } from "vitest";
import { localFetch } from "@/lib/local/backend";

// Чанк с openai в офлайне не скачался: модуль падает ещё при загрузке.
vi.mock("@/lib/local/ai", () => {
  throw new Error("Нет сети");
});

describe("локальный сервер без сети", () => {
  it("сохранение ключа без загрузки openai говорит про интернет, а не про браузер", async () => {
    const response = await localFetch("/api/key", "PUT", { key: "sk-wrong-key-123" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Не удалось загрузить тренера. Проверь интернет или обнови страницу",
      code: "unavailable",
    });
  });
});
