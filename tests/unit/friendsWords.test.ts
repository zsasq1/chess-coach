import { describe, expect, it } from "vitest";
import { nameProblem } from "@/lib/friends/protocol";
import { presence, scoreText, terms } from "@/lib/friends/words";

const NOW = 1_800_000_000_000, MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const seen = (ago: number, more = {}) => presence({ online: false, playing: false, seen: NOW - ago, ...more }, NOW);

describe("слова о друзьях", () => {
  it("когда друг был на сайте", () => {
    expect(seen(DAY, { online: true })).toBe("В сети");
    expect(seen(DAY, { online: true, playing: true })).toBe("Играет");
    expect(seen(-5 * MINUTE)).toBe("В сети минуту назад");
    expect(seen(23 * MINUTE)).toBe("В сети 23 мин назад");
    expect(seen(HOUR)).toBe("В сети 1 час назад");
    expect(seen(2.9 * HOUR)).toBe("В сети 2 часа назад");
    expect(seen(11 * HOUR)).toBe("В сети 11 часов назад");
    expect(seen(30 * HOUR)).toBe("В сети вчера");
    expect(seen(5 * DAY)).toBe("В сети 5 дней назад");
    expect(seen(60 * DAY)).toBe("Давно не в сети");
  });

  it("счёт партий", () => {
    expect(scoreText({ won: 0, lost: 0, drawn: 0 })).toBe("Вы ещё не играли");
    expect(scoreText({ won: 3, lost: 1, drawn: 0 })).toBe("Счёт 3 : 1");
    expect(scoreText({ won: 0, lost: 0, drawn: 2 })).toBe("Счёт 0 : 0, ничьих 2");
  });

  it("цвет в вызове назван для того, кто читает", () => {
    const call = { time: { base: 900, inc: 10 }, color: "w", rated: true } as const;
    expect(terms(call)).toBe("15 + 10, на рейтинг, ты играешь чёрными");
    expect(terms(call, true)).toBe("15 + 10, на рейтинг, ты играешь белыми");
    expect(terms({ ...call, color: "random", rated: false })).toBe("15 + 10, без рейтинга, цвет случайный");
  });

  it("ник: обычные буквы можно, а невидимое, значки поверх соседей и похожие буквы вперемешку — нет", () => {
    for (const name of ["Ёжик_7", "KnightRun", "Бабушка_Лида1945", "Їжак", "123"]) expect(nameProblem(name), name).toBeNull();
    for (const name of ["аб\u202eвг", "ab\u200bc", "аб\u0488\u0488", "аб\u2de0в", "\u017fam", "<b>x</b>", "_abc", "TagRusN\u0435t"]) expect(nameProblem(name), JSON.stringify(name)).not.toBeNull();
  });
});
