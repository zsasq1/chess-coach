import { existsSync, readdirSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import times from "@/lib/coach/emotion-times.json";
import { EMOTION_NAMES, emotionOf, HOLD, mistakeMood, outcomeMood, REST, seldom, turnMood, type Mood } from "@/lib/coach/emotions";

describe("анимации тренера", () => {
  it("у каждой эмоции есть картинка, и кадров в ней столько же, сколько длительностей", async () => {
    expect(readdirSync("public/coach").sort()).toEqual([...EMOTION_NAMES, "calm"].map((name) => `${name}.webp`).sort());
    expect(Object.keys(times).sort()).toEqual([...EMOTION_NAMES].sort());
    for (const name of EMOTION_NAMES) {
      const { width, height } = await sharp(`public/coach/${name}.webp`).metadata();
      expect({ name, width, height }).toEqual({ name, width: 256, height: 256 * times[name].length });
      expect(HOLD[name], name).toBeLessThan(times[name].length);
    }
    expect(existsSync("public/coach/calm.webp")).toBe(true);
  });

  it("реплики из старых партий тоже получают лицо", () => {
    expect([emotionOf("happy"), emotionOf("worried"), emotionOf("calm")]).toEqual(["good_move", "warning", null]);
  });
});

describe("какое лицо к какой реплике", () => {
  it("ошибки: тренер предостерегает", () => {
    expect([mistakeMood("blunder"), mistakeMood("miss"), mistakeMood("mistake")]).toEqual(["blunder", "sigh", "warning"]);
  });

  it("на обычный ход, даже лучший, лицо не меняется", () => {
    for (const cls of ["best", "excellent", "good", "book", "inaccuracy"] as const) expect(turnMood({ cls }), cls).toBe("calm");
    expect(turnMood({})).toBe("calm");
    expect(turnMood({ cls: "great" })).toBe("good_move");
    expect(turnMood({ cls: "brilliant", captured: "q" })).toBe("brilliant");
  });

  it("взятия: потерянной фигуры жалко, пешки и размена — нет", () => {
    expect(turnMood({ cls: "best", captured: "q" })).toBe("cry");
    expect(turnMood({ cls: "good", captured: "n" })).toBe("facepalm");
    expect(turnMood({ cls: "best", captured: "q", traded: true })).toBe("calm");
    expect(turnMood({ cls: "good", captured: "p" })).toBe("calm");
    expect(turnMood({ cls: "inaccuracy", captured: "r" })).toBe("calm");
  });

  it("между эмоциями тренер спокоен", () => {
    const quiet: Mood[] = Array(REST).fill("calm");
    expect(seldom("check", [])).toBe("check");
    expect(seldom("check", ["blunder", ...quiet])).toBe("check");
    expect(seldom("check", ["blunder", ...quiet.slice(1)])).toBe("calm");
    expect(seldom("blunder", ["blunder"])).toBe("calm");
    // Самое редкое и важное показываем всегда.
    expect([seldom("brilliant", ["blunder"]), seldom("cry", ["blunder"])]).toEqual(["brilliant", "cry"]);
    // Даже если повод есть на каждом ходу, лицо меняется не чаще раза в шесть реплик.
    const shown: Mood[] = [];
    for (let i = 0; i < 60; i++) shown.push(seldom("facepalm", shown));
    expect(shown.filter(emotionOf)).toHaveLength(10);
  });

  it("шахи и конец партии", () => {
    expect(turnMood({ cls: "good", playerChecks: true })).toBe("check");
    expect(outcomeMood("win", true)).toBe("champion");
    expect(outcomeMood("win", false)).toBe("victory");
    expect(outcomeMood("loss", true)).toBe("checkmate");
    expect(outcomeMood("loss", false)).toBe("love");
    expect(outcomeMood("draw", false)).toBe("focus");
  });
});
