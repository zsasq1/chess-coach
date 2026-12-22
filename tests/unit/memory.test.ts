import { afterEach, describe, expect, it, vi } from "vitest";
import { accessMode, checkPassword, createSession, hasAccess, SESSION_DAYS, validSession } from "@/lib/auth";
import { nextReview } from "@/lib/game/repetition";
import { speakable } from "@/lib/voice/text";

afterEach(() => vi.unstubAllEnvs());

describe("повторение задач", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const days = (date: Date) => (date.getTime() - now.getTime()) / 86_400_000;

  it("верные решения подряд: через 1, 3, 7 и 21 день, затем задача выучена", () => {
    let stage = 0;
    const seen = [1, 2, 3, 4].map(() => {
      const next = nextReview(stage, true, now);
      stage = next.stage;
      return [days(next.dueAt), next.learned];
    });
    expect(seen).toEqual([[1, false], [3, false], [7, false], [21, true]]);
  });

  it("ошибка возвращает задачу в начало через десять минут", () => {
    const next = nextReview(3, false, now);
    expect(next).toMatchObject({ stage: 0, learned: false });
    expect(days(next.dueAt) * 24 * 60).toBeCloseTo(10);
  });
});

describe("вход по паролю", () => {
  const setup = (values: Record<string, string>) => {
    for (const key of ["APP_PASSWORD", "SESSION_SECRET", "ALLOW_OPEN_ACCESS", "VERCEL"]) vi.stubEnv(key, values[key] ?? "");
    vi.stubEnv("NODE_ENV", (values.NODE_ENV ?? "production") as "production");
  };

  it("на своём компьютере без пароля открыто, в интернете закрыто", () => {
    setup({ NODE_ENV: "development" });
    expect(accessMode()).toBe("open");
    setup({});
    expect(accessMode()).toBe("closed");
    setup({ APP_PASSWORD: "пароль" });
    expect(accessMode()).toBe("closed");
    setup({ ALLOW_OPEN_ACCESS: "1", VERCEL: "1" });
    expect(accessMode()).toBe("closed");
    expect(hasAccess(undefined)).toBe(false);
  });

  it("сессия действует до срока и ломается от подделки и смены пароля", () => {
    setup({ APP_PASSWORD: "пароль", SESSION_SECRET: "секрет" });
    expect(checkPassword("пароль")).toBe(true);
    expect(checkPassword("Пароль")).toBe(false);
    const token = createSession(0);
    const end = SESSION_DAYS * 86_400_000;
    expect(validSession(token, end - 1)).toBe(true);
    expect(validSession(token, end + 1)).toBe(false);
    expect(validSession(token.replace(/^\d+/, String(end * 2)), 1)).toBe(false);
    expect(hasAccess(createSession())).toBe(true);
    vi.stubEnv("APP_PASSWORD", "другой");
    expect(validSession(token, 1)).toBe(false);
  });
});

it("голос читает поля по-русски", () => {
  expect(speakable("Конь f3 нападает на e5 и бьёт на h8.")).toBe("Конь эф три нападает на е пять и бьёт на аш восемь.");
});
