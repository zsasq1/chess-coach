import { describe, expect, it } from "vitest";
import {
  answer, answerTest, awardFor, currentRun, goTo, isFinished, isPassed, jumpUp, LAST_LEVEL, LESSON_GOAL, LESSON_STEPS, lessonStep,
  levelForRating, levelRange, miss, NEW_PROGRESS, pickRun, pickTest, placedLevel, RANKS, rankOf, restore, SKIP_LEVEL, skipTest, stepOf, streak,
  suggestStep, TEST_LENGTH, testRating, tooEasy, unfinished, type Progress,
} from "@/lib/game/levels";

const pool = Array.from({ length: 20 }, (_, i) => `p${i}`);
const started = (patch: Partial<Progress> = {}): Progress => ({ ...NEW_PROGRESS, started: true, ...patch });
const marks = (right: number): boolean[] => Array.from({ length: 10 }, (_, i) => i < right);

/** Решает задачи подряд на уровне, где стоит пешка. */
function play(progress: Progress, answers: boolean[]): Progress {
  return answers.reduce((p, first) => answer(p, currentRun(p, pool), first), progress);
}

describe("лестница", () => {
  it("каждый уровень труднее прошлого, между уровнями нет дыр", () => {
    for (let level = 1; level <= LAST_LEVEL; level++) expect(levelRange(level).from).toBe(levelRange(level - 1).to);
    expect(levelRange(0).from).toBe(600);
    expect(levelRange(LAST_LEVEL).to).toBe(2600);
    expect(RANKS).toHaveLength(8);
  });

  it("рейтинг переводится в уровень и обратно", () => {
    for (let level = 0; level <= LAST_LEVEL; level++) expect(levelForRating(levelRange(level).from)).toBe(level);
    expect(levelForRating(100)).toBe(0);
    expect(levelForRating(5000)).toBe(LAST_LEVEL);
    expect([rankOf(14), stepOf(14)]).toEqual([2, 5]);
  });
});

describe("подход", () => {
  it.each([[7, false, null], [8, true, "Конь"], [9, true, "Ладья"], [10, true, "Ферзь"]])("%i из 10", (right, passed, award) => {
    const after = play(started({ level: 3, open: 3 }), marks(right));
    expect(isFinished(after.run!)).toBe(true);
    expect(isPassed(after, 3)).toBe(passed);
    expect(awardFor(after.best[3])?.name ?? null).toBe(award);
    expect(after.open).toBe(passed ? 4 : 3);
    expect(after.level).toBe(passed ? 4 : 3);
    expect(after.run!.firstPass ?? false).toBe(passed);
  });

  it("следующий уровень открывается только после десятой задачи", () => {
    const nine = play(started(), Array(9).fill(true));
    expect(nine.open).toBe(0);
    expect(play(nine, [false]).open).toBe(1);
  });

  it("худший результат не портит лучший, а повтор не открывает лишнего", () => {
    const passed = play(started(), marks(10));
    const again = play(goTo(passed, 0), marks(3));
    expect(again.best[0]).toBe(10);
    expect(again.open).toBe(1);
    const third = play(goTo(again, 0), marks(9));
    expect(third.run!.firstPass).toBe(false);
    expect(third.level, "пешка идёт к непройденному").toBe(1);
  });

  it("после повтора пешка пропускает уже пройденные уровни", () => {
    const progress = started({ level: 0, open: 3, best: { 1: 9, 2: 8 } });
    expect(play(progress, marks(8)).level).toBe(3);
  });

  it("на последнем уровне идти некуда", () => {
    const top = play(started({ level: LAST_LEVEL, open: LAST_LEVEL }), marks(10));
    expect([top.level, top.open]).toEqual([LAST_LEVEL, LAST_LEVEL]);
  });

  it("ошибка до перезагрузки страницы не прощается", () => {
    const progress = started();
    const after = answer(miss(progress, currentRun(progress, pool)), currentRun(miss(progress, currentRun(progress, pool)), pool), true);
    expect(after.run!.marks).toEqual([false]);
    expect(after.run!.missed).toBeUndefined();
    expect(after.solved[0]).toBeUndefined();
  });

  it("новый подход начинается с нерешённых задач", () => {
    const failed = play(started(), [true, false, true, true, false, true, true, true, false, true]);
    const next = currentRun(goTo(failed, 0), pool);
    expect(next.marks).toEqual([]);
    expect(next.ids).toEqual(["p1", "p4", "p8", "p10", "p11", "p12", "p13", "p14", "p15", "p16"]);
  });

  it("когда нерешённых не хватает, добавляются решённые давно", () => {
    const solved = [...pool.slice(3), "чужая"];
    expect(pickRun(pool, solved)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]);
    expect(pickRun(pool, [...pool].reverse())).toEqual([...pool].reverse().slice(0, 10));
  });

  it("прерванный подход продолжается с того же места", () => {
    const half = play(started({ level: 2, open: 5 }), [true, false, true, true]);
    const saved = restore(JSON.parse(JSON.stringify(half)));
    expect(unfinished(saved, 2)).toBe(4);
    expect(currentRun(saved, pool)).toEqual(half.run);
    expect(currentRun(goTo(saved, 2), pool).marks).toHaveLength(4);
    expect(unfinished(saved, 1)).toBe(0);
    expect(goTo(saved, 1).run, "другой уровень — другой подход").toBeNull();
    // Если задачи в файле заменили, старый подход продолжить нельзя.
    expect(currentRun(saved, pool.map((id) => `новая-${id}`)).marks).toEqual([]);
  });

  it("закрытый уровень выбрать нельзя", () => {
    expect(goTo(started({ open: 4 }), 30).level).toBe(4);
  });
});

describe("слишком легко", () => {
  const run = (answers: boolean[], level = 0) => ({ level, ids: pool.slice(0, 10), marks: answers });

  it("предлагается после пяти верных подряд, пока уровень ещё не пройден", () => {
    expect(tooEasy(run([true, true, true, true]))).toBe(false);
    expect(tooEasy(run([true, true, true, true, true]))).toBe(true);
    expect(tooEasy(run([true, true, true, true, false, true]))).toBe(false);
    expect(tooEasy(run([false, true, true, true, true, true]))).toBe(true);
    expect(tooEasy(run(Array(8).fill(true)))).toBe(false);
    expect(tooEasy(run([true, true, true, true, true], LAST_LEVEL))).toBe(false);
    expect(streak([true, false, true, true])).toBe(2);
    expect(streak([true, false])).toBe(0);
  });

  it("открывает следующий уровень, а этот остаётся непройденным", () => {
    const after = jumpUp(play(started({ level: 7, open: 7 }), Array(5).fill(true)), 7);
    expect([after.level, after.open, after.run]).toEqual([8, 8, null]);
    expect(isPassed(after, 7)).toBe(false);
    expect(after.solved[7]).toHaveLength(5);
  });
});

describe("подбор уровня", () => {
  const items = Array.from({ length: 160 }, (_, i) => ({ id: `t${i}`, rating: 606 + i * 12.5 }));
  function test(progress: Progress, solves: (rating: number, i: number) => boolean): Progress {
    let state: Progress = { ...progress, test: null };
    for (let i = 0; i < TEST_LENGTH; i++) {
      const puzzle = pickTest(items, state);
      state = answerTest(state, puzzle.id, solves(puzzle.rating, i));
    }
    return state;
  }

  it("всё верно — Гроссмейстер, всё неверно — первый уровень", () => {
    const top = test(NEW_PROGRESS, () => true);
    expect(RANKS[rankOf(top.level)].name).toBe("Гроссмейстер");
    expect(top.open, "всё ниже открыто").toBe(top.level);
    const bottom = test(NEW_PROGRESS, () => false);
    expect([bottom.level, bottom.open, bottom.placed]).toEqual([0, 0, 600]);
    expect(bottom.started).toBe(true);
  });

  it("вперемешку — середина", () => {
    const mixed = test(NEW_PROGRESS, (_, i) => i % 2 === 0);
    expect(mixed.placed).toBeGreaterThan(1100);
    expect(mixed.placed).toBeLessThan(1450);
    expect(levelRange(mixed.level).to).toBeLessThan(mixed.placed!);
  });

  it.each([800, 1100, 1500, 1900, 2300])("находит ученика, который решает задачи до %i", (skill) => {
    const { placed } = test(NEW_PROGRESS, (rating) => rating <= skill);
    expect(Math.abs(placed! - skill)).toBeLessThan(130);
  });

  it("после верного ответа задача труднее, после ошибки легче, старт около 1100", () => {
    const first = pickTest(items, NEW_PROGRESS);
    expect(Math.abs(first.rating - 1100)).toBeLessThan(15);
    expect(pickTest(items, answerTest(NEW_PROGRESS, first.id, true)).rating).toBeGreaterThan(first.rating + 200);
    expect(pickTest(items, answerTest(NEW_PROGRESS, first.id, false)).rating).toBeLessThan(first.rating - 200);
    expect(testRating([])).toBe(1100);
  });

  it("новый подбор не повторяет задач и не закрывает открытое", () => {
    const first = test(started({ open: 30, level: 30 }), () => false);
    expect([first.level, first.open]).toEqual([0, 30]);
    const second = test(first, () => false);
    expect(new Set(second.tested).size).toBe(2 * TEST_LENGTH);
    expect(placedLevel(second.test!.answers)).toBe(0);
  });

  it("подбор можно пропустить: открыты разряды до третьего", () => {
    const skipped = skipTest(NEW_PROGRESS);
    expect([skipped.started, skipped.level, skipped.open]).toEqual([true, SKIP_LEVEL, SKIP_LEVEL]);
    expect(RANKS[rankOf(skipped.level)].name).toBe("Третий разряд");
    expect(goTo(skipped, 0).level).toBe(0);
  });
});

describe("ступени уроков", () => {
  const none = [0, 0, 0, 0, 0];

  it("рейтинг попадает в свою ступень", () => {
    LESSON_STEPS.forEach(({ from, to }, step) => {
      expect(lessonStep(from)).toBe(step);
      expect(lessonStep(to - 1)).toBe(step);
    });
    expect(lessonStep(2500)).toBe(4);
  });

  it("без подбора — вторая ступень, с подбором — подходящая", () => {
    expect(suggestStep(null, none, null)).toBe(1);
    expect(suggestStep(skipTest(NEW_PROGRESS), none, null)).toBe(1);
    expect(suggestStep(started({ placed: 1700, level: levelForRating(1550) }), none, null)).toBe(3);
    expect(suggestStep(started({ level: 1, best: { 0: 8 } }), none, null)).toBe(0);
  });

  it("не опускает ниже подходящей, остаётся на выбранной выше и пропускает пройденные", () => {
    const placed = started({ placed: 1300, level: levelForRating(1150) });
    expect(suggestStep(placed, none, 0)).toBe(2);
    expect(suggestStep(placed, none, 3)).toBe(3);
    expect(suggestStep(placed, [0, 0, LESSON_GOAL, 0, 0], 2)).toBe(3);
    expect(suggestStep(placed, [0, 0, LESSON_GOAL, LESSON_GOAL, LESSON_GOAL], 2)).toBe(2);
  });
});
