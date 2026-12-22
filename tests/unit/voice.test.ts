import { describe, expect, it, vi } from "vitest";
import { withStress } from "@/lib/voice/stress";
import { numberWords, sentences, speakable } from "@/lib/voice/text";

describe("текст для голоса", () => {
  it.each([[0, "ноль"], [7, "семь"], [12, "двенадцать"], [20, "двадцать"], [45, "сорок пять"], [100, "сто"], [318, "триста восемнадцать"], [1240, "тысяча двести сорок"], [2005, "две тысячи пять"], [9000, "девять тысяч"]])(
    "%i",
    (n, words) => expect(numberWords(n)).toBe(words),
  );
  it("поля и числа словами", () => expect(speakable("Ход 12, конь f3. Мат в 2 хода!")).toBe("Ход двенадцать, конь эф три. Мат в два хода!"));
  it("предложения: короткие склеены с соседом", () =>
    expect(sentences("Верно! Конь выходит в игру и нападает. Я защищаю пешку… Твой ход?")).toEqual([
      "Верно! Конь выходит в игру и нападает.",
      "Я защищаю пешку… Твой ход?",
    ]));
  it("длинное предложение не приклеивается к короткому, чтобы речь началась быстрее", () =>
    expect(sentences("Привет! Я Семёныч. Конь на эф три выходит в игру и нападает на пешку.")).toEqual([
      "Привет! Я Семёныч.",
      "Конь на эф три выходит в игру и нападает на пешку.",
    ]));
  it("пустой текст", () => expect(sentences("  ")).toEqual([]));
});

describe("ударения", () => {
  const dictionaries = {
    accents: { король: "кор+оль", слона: "слон+а" },
    yo: { еще: "ещё" },
    homographs: { замок: [], доска: [], constructor: [] },
  };
  const guess = vi.fn(async (word: string) => (word === "цугцванга" ? 5 : -1));
  const mark = async (text: string) => (await withStress(text, dictionaries, guess)).replaceAll("\u0301", "'");

  it("словарь, модель и свои слова", async () => {
    expect(await mark("Король и слона бьёт.")).toBe("Коро'ль и слона' бьёт.");
    expect(await mark("Доска, фЕРзевый")).toBe("Доска', фЕ'Рзевый");
    expect(await mark("цугцванга")).toBe("цугцва'нга");
  });
  it("возвращает букву ё", async () => expect(await mark("Еще раз, еще")).toBe("Ещё раз, ещё"));
  it("не трогает короткие, спорные и неизвестные слова", async () =>
    expect(await mark("Мат. Замок, абракадабра")).toBe("Мат. Замок, абракадабра"));
  it("каждое слово спрашивает у модели один раз", async () => {
    guess.mockClear();
    await mark("пешками пешками пешками");
    expect(guess).toHaveBeenCalledTimes(1);
  });
});
