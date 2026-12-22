import { existsSync, readdirSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import times from "@/lib/coach/emotion-times.json";
import { EMOTION_NAMES, emotionOf, HOLD, mistakeMood, outcomeMood, turnMood } from "@/lib/coach/emotions";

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

  it("хорошие ходы", () => {
    expect(turnMood({ cls: "brilliant", captured: "q" })).toBe("brilliant");
    expect(turnMood({ cls: "best" })).toBe("good_move");
    expect(turnMood({ cls: "great", threat: true })).toBe("good_move");
    expect(turnMood({ cls: "excellent" })).toBe("wink");
    expect(turnMood({ cls: "good" })).toBe("calm");
    expect(turnMood({ cls: "good", threat: true })).toBe("trap");
    expect(turnMood({ cls: "inaccuracy" })).toBe("confused");
    expect(turnMood({})).toBe("calm");
  });

  it("взятия: потерянной фигуры жалко, пешки и размена — нет", () => {
    expect(turnMood({ cls: "best", captured: "q" })).toBe("cry");
    expect(turnMood({ cls: "good", captured: "n" })).toBe("facepalm");
    expect(turnMood({ cls: "best", captured: "q", traded: true })).toBe("good_move");
    expect(turnMood({ cls: "good", captured: "p" })).toBe("calm");
    expect(turnMood({ cls: "inaccuracy", captured: "r" })).toBe("confused");
  });

  it("шахи и конец партии", () => {
    expect(turnMood({ cls: "good", playerChecks: true })).toBe("check");
    expect(turnMood({ cls: "best", coachChecks: true })).toBe("warning");
    expect(outcomeMood("win", true)).toBe("champion");
    expect(outcomeMood("win", false)).toBe("victory");
    expect(outcomeMood("loss", true)).toBe("checkmate");
    expect(outcomeMood("loss", false)).toBe("love");
    expect(outcomeMood("draw", false)).toBe("focus");
  });
});
