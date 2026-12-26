import { Chess } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COURSES } from "@/data/openings";
import data from "@/data/openings-book.json";
import { positionKey } from "@/lib/chess/notation";
import { createBook, openingOf, russianOpening } from "@/lib/chess/openings";
import { buildFacts, describeThreat, explainMistake, moveNotes, punish, threatPosition, turnedHard, type TurnFacts } from "@/lib/coach/facts";
import { buildHints } from "@/lib/coach/hints";
import { writeMove, type Ai } from "@/lib/coach/ai";
import { movePrompt } from "@/lib/coach/prompt";
import { HARD_WORDS, PRAISE, ROOM, templateComment } from "@/lib/coach/templates";
import { mentions, normalizeText, validateComment } from "@/lib/coach/validate";
import { moveMotifs } from "@/lib/chess/tactics";
import { CLASS_LABEL, isBad, type MoveClass } from "@/lib/engine/classify";
import type { UciEngine } from "@/lib/engine/uci";
import { judgeMove } from "@/lib/game/judge";
import { nodeEngine } from "@/scripts/node-engine";

let engine: UciEngine;
beforeAll(async () => { engine = await nodeEngine(); });
afterAll(() => engine.close());

async function mistake(fen: string, uci: string) {
  const chess = new Chess(fen);
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
  const before = await engine.analyse(fen, { multiPv: 3, depth: 12 });
  const after = await engine.analyse(move.after, { depth: 12 });
  return { before, after, fenAfter: move.after, ...explainMistake(fen, uci, before, after) };
}

describe("объяснение ошибок", () => {
  it("детский мат: предупреждает о мате", async () => {
    // 1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6?? 4.Qxf7#
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    const result = await mistake(fen, "g8f6");
    expect(result.notes[0]).toBe("Теперь у меня есть мат в 1 ход.");
    expect(result.refutation).toMatchObject({ from: "h5", to: "f7" });
  });
  it("фигура поставлена под бой", async () => {
    const fen = "rnbqkbnr/ppp1ppp1/7p/3p4/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3";
    const result = await mistake(fen, "f3g5");
    expect(result.notes[0]).toContain("Конь g5 попадает под бой");
  });
  it("ход снимает защиту с другой фигуры", async () => {
    const fen = "4k3/pp3ppp/8/2b5/4N3/3P4/PP3PPP/2r1NRK1 w - - 0 1";
    const result = await mistake(fen, "d3d4");
    expect(result.notes.length).toBeGreaterThan(0);
  });
  it("не называет лучший ход", async () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    const { before, notes } = await mistake(fen, "g8f6");
    const best = before.lines[0].pv[0].slice(2, 4);
    expect(notes.join(" ")).not.toContain(best);
  });
});

describe("угрозы и подсказки", () => {
  it("замечает угрозу мата после Фh5", async () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    const flipped = threatPosition(fen)!;
    const threat = describeThreat(flipped, await engine.analyse(flipped, { depth: 10 }));
    expect(threat?.text).toBe("Я угрожаю поставить мат в 1 ход.");
    expect(threat?.arrow.to).toBe("f7");
  });
  it("в начальной позиции угроз нет", async () => {
    const fen = threatPosition(new Chess().fen())!;
    expect(describeThreat(fen, await engine.analyse(fen, { depth: 10 }))).toBeNull();
  });
  it("первые две ступени не раскрывают ход", async () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 3 3";
    const hints = buildHints(fen, await engine.analyse(fen, { depth: 10 }));
    expect(hints).toHaveLength(3);
    expect(hints[0].text).toContain("мат в один ход");
    expect(hints[1].text).toContain("ферзь на h5");
    expect(hints[1].text).not.toContain("f7");
    expect(hints[2].text).toContain("ферзь бьёт на f7");
    expect(hints[2].arrow).toMatchObject({ from: "h5", to: "f7" });
  });
});

describe("факты и шаблоны", () => {
  const EMPTY = { phase: "opening", moveNumber: 2, playerColor: "w", opening: null, evaluation: "", board: "доска", paused: false, secret: null } as const;
  it("комментарий без ИИ складывается из проверенных фактов", async () => {
    const start = new Chess().fen();
    const before = await engine.analyse(start, { multiPv: 3, depth: 10 });
    const first = new Chess(start);
    first.move("e4");
    const fenBefore = first.fen();
    first.move("e5");
    const facts = buildFacts({
      fen: first.fen(), playerColor: "w", opening: "Открытый дебют", playerPoints: 0.53, paused: false,
      player: { fenBefore: start, uci: "e2e4", cls: "book", before, mistake: null },
      coach: { fenBefore, uci: "e7e5", threat: null },
    });
    const text = templateComment(facts);
    expect(text).toContain("Мой ответ: пешка e5.");
    expect(text).toContain("Пешка борется за центр.");
    expect(facts.secret).toBeNull();
    expect(validateComment(text, { fens: [start, fenBefore, first.fen()] }).ok).toBe(true);
  });
  it("фраза не повторяет название значка, которое стоит перед ней", () => {
    for (const [cls, phrases] of Object.entries(PRAISE)) {
      // «Хороший ход.» — и в фразе не должно быть ни «хорош…», ни «ход».
      const roots = CLASS_LABEL[cls as MoveClass].toLowerCase().split(" ").map((word) => word.slice(0, 5));
      for (const phrase of [...phrases, ...(isBad(cls as MoveClass) ? [] : HARD_WORDS)])
        for (const root of roots) expect(` ${phrase.toLowerCase()}`, `${CLASS_LABEL[cls as MoveClass]}. ${phrase}`).not.toContain(` ${root}`);
    }
  });
  it("реплика помещается в облачко: сначала уходит похвала, а ответ и угроза остаются", () => {
    const facts: TurnFacts = {
      ...EMPTY,
      player: { move: "конь f3", cls: "excellent", notes: ["Конь f3 нападает на пешку e5."], better: null },
      coach: { move: "конь c6", notes: ["Конь c6 защищает пешку e5."], threat: null },
    };
    const praised = (text: string) => PRAISE.excellent.some((phrase) => text.includes(phrase));
    const short = templateComment(facts);
    expect(praised(short), short).toBe(true);
    expect(short).toMatch(/Конь f3 нападает на пешку e5\. Мой ответ: конь c6\. Конь c6 защищает пешку e5\.$/);
    const threat = "Я угрожаю поставить мат в 2 хода.";
    const long = templateComment({ ...facts, player: { ...facts.player!, notes: ["Конь f3 нападает сразу на e5 и d4."] }, coach: { ...facts.coach!, threat } });
    expect(long).toBe(`Конь f3 нападает сразу на e5 и d4. Мой ответ: конь c6. ${threat}`);
    for (const text of [short, long]) expect(text.length + CLASS_LABEL.excellent.length, text).toBeLessThanOrEqual(ROOM);
  });
  it("в тяжёлой позиции вместо похвалы честное слово, и ИИ просят о том же", () => {
    const facts: TurnFacts = {
      ...EMPTY, hard: true,
      player: { move: "пешка h6", cls: "good", notes: [], better: null },
      coach: { move: "пешка e4", notes: ["Пешка борется за центр."], threat: null },
    };
    const text = templateComment(facts);
    expect(HARD_WORDS.some((words) => text.startsWith(words)), text).toBe(true);
    expect(PRAISE.good.some((phrase) => text.includes(phrase)), text).toBe(false);
    expect(text).toContain("Мой ответ: пешка e4. Пешка борется за центр.");
    expect(movePrompt(facts, [])).toContain('"сказать_что_трудно":true');
    expect(movePrompt({ ...facts, hard: false }, [])).not.toContain("сказать_что_трудно");
  });
  it("о тяжёлой позиции говорится один раз, пока она не выправится", () => {
    const told = { white: 0.75, hard: true };
    expect(turnedHard(0.31, "b", [])).toBe(false);
    expect(turnedHard(0.25, "b", [{ white: 0.5 }])).toBe(true);
    expect(turnedHard(0.2, "b", [told, { white: 0.8 }])).toBe(false);
    // 0.35 — ещё не выправилась, 0.45 — уже да.
    expect(turnedHard(0.2, "b", [told, { white: 0.65 }, { white: 0.8 }])).toBe(false);
    expect(turnedHard(0.2, "b", [told, { white: 0.55 }, { white: 0.8 }])).toBe(true);
    expect(turnedHard(0.2, "w", [{ white: 0.25, hard: true }, { white: 0.45 }])).toBe(true);
  });
  it("вилка описана с правильными падежами", () => {
    const notes = moveNotes(moveMotifs("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")!);
    expect(notes[0]).toBe("Конь c7 нападает сразу на ладью a8 и короля e8: это вилка.");
  });
});

describe("проверка ответов ИИ", () => {
  const fens = [new Chess().fen()];
  it("исправляет кириллицу в названиях полей", () => {
    expect(normalizeText("Пешка **е4** и конь с3")).toBe("Пешка e4 и конь c3");
    expect(normalizeText("у тебя с 4 пешками")).toBe("у тебя с 4 пешками");
  });
  it("находит упоминания в разных падежах", () => {
    expect(mentions("конём на f3, слона c4 и Nxe5")).toEqual([
      { piece: "n", square: "f3" }, { piece: "b", square: "c4" }, { piece: "n", square: "e5" },
    ]);
    expect(mentions("в конце партии")).toEqual([]);
  });
  it("отклоняет выдуманные фигуры и ходы", () => {
    expect(validateComment("Выводи коня на f3.", { fens }).ok).toBe(true);
    expect(validateComment("Твой ферзь на h5 очень силён.", { fens }).ok).toBe(false);
    expect(validateComment("Сыграй слон c4.", { fens }).ok).toBe(false);
  });
  it("не даёт раскрыть лучший ход во время паузы", () => {
    const secret = { piece: "n", to: "f3" };
    expect(validateComment("Лучше было конь f3.", { fens, secret }).ok).toBe(false);
    expect(validateComment("Подумай о развитии фигур.", { fens, secret }).ok).toBe(true);
  });
  it("ответ на ошибку назвать можно, а лучший ход по-прежнему нельзя", async () => {
    // 1. e4 g6: ферзя на h5 заберёт пешка.
    const fen = "rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
    const { before, after } = await mistake(fen, "d1h5");
    const { reply, notes } = punish(fen, "d1h5", before, after)!;
    const facts = buildFacts({
      fen: reply.after, playerColor: "w", opening: null, playerPoints: 0.1, paused: true,
      player: { fenBefore: fen, uci: "d1h5", cls: "blunder", before, mistake: { notes, refutation: null } },
      coach: { fenBefore: reply.before, uci: reply.from + reply.to, threat: null },
    });
    expect(facts.coach!.move).toBe("пешка бьёт на h5");
    expect(templateComment(facts).match(/h5/g), "поле ответа названо один раз").toHaveLength(1);
    const { secret } = facts;
    const say = (text: string, from = facts) => {
      const create = async () => ({ choices: [{ message: { content: JSON.stringify({ text }) } }] });
      return writeMove({ client: { chat: { completions: { create } } }, model: "", record: async () => {} } as unknown as Ai, {
        facts: from, fens: [fen, reply.before, reply.after], recent: [],
      });
    };
    expect((await say("Я забираю ферзя: пешка бьёт на h5. Верни ход.")).text).toContain("h5");
    expect((await say(`Лучше было пойти на ${secret!.to}.`)).reason).toBe("раскрыт лучший ход");
    // Лучший ход вёл на то же поле, куда ответил тренер, а в объяснении его нет.
    const same = { ...facts, secret: { ...secret!, to: "h5" }, player: { ...facts.player!, move: "", notes: ["Это вилка."] } };
    expect((await say("Мой ответ: пешка бьёт на h5.", same)).text).toContain("h5");
  });
  it("отклоняет пустой, длинный и нерусский ответ", () => {
    expect(validateComment("   ", { fens }).ok).toBe(false);
    expect(validateComment("а".repeat(500), { fens }).ok).toBe(false);
    expect(validateComment("Great move!", { fens }).ok).toBe(false);
  });
});

describe("дебюты", () => {
  const book = createBook(data as never);
  it("узнаёт итальянскую партию и её продолжение", () => {
    const chess = new Chess();
    const fens: string[] = [];
    for (const san of ["e4", "e5", "Nf3", "Nc6", "Bc4", "a6", "a3", "a5"]) { chess.move(san); fens.push(chess.fen()); }
    expect(book.has(positionKey(fens[4]))).toBe(true);
    expect(openingOf(book, fens)).toBe("Итальянская партия");
  });
  it("гамбит внутри большого дебюта называет по имени", () => {
    const after = (moves: string) => {
      const chess = new Chess();
      return moves.split(" ").map((san) => { chess.move(san); return chess.fen(); });
    };
    expect(openingOf(book, after("e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4"))).toBe("Гамбит Эванса");
    expect(openingOf(book, after("e4 e5 Nc3 Nf6 f4"))).toBe("Венский гамбит");
    expect(openingOf(book, after("d4 d5 c4 e5"))).toBe("Контргамбит Альбина");
    expect(openingOf(book, after("e4 e5 Nc3 Nf6"))).toBe("Венская партия");
  });

  it("у каждого дебюта из базы русское название", () => {
    // Латиницей пишутся только поля.
    const english = Object.values((data as unknown as { names: Record<string, string> }).names).map(russianOpening).filter((name) => /[A-Za-z]{2}/.test(name));
    expect([...new Set(english)]).toEqual([]);
  });
  it("тренер не ругает за ход, которому учит сам, даже если движок его недооценил", async () => {
    const chess = new Chess();
    for (const san of "e4 e5 d4 exd4 c3 dxc3 Bc4 cxb2 Bxb2 d5 Bxd5 Nf6".split(" ")) chess.move(san);
    const fenBefore = chess.fen();
    const move = chess.move("Bxf7+");
    // Так видит эту жертву быстрый поиск: будто слон просто потерян.
    const line = (cp: number, pv: string) => ({ multipv: 1, depth: 14, cp, mate: null, pv: [pv] });
    const hasty = { analyse: async (fen: string) => ({ fen, best: "e8f7", lines: [line(434, "e8f7")] }) } as unknown as UciEngine;
    const judge = (known: typeof book) =>
      judgeMove({ engine: hasty, fenBefore, move, before: { fen: fenBefore, best: "b1c3", lines: [line(-51, "b1c3")] }, previous: null, previousPoints: null, book: known });
    expect((await judge(book)).cls).toBe("blunder");
    const taught = await judge(createBook(data as never, COURSES));
    expect(taught).toMatchObject({ loss: 0, mistake: null, puzzle: null, score: "0.5" });
    expect(isBad(taught.cls)).toBe(false);
  });
  it("ошибки соперника в вариантах остаются ошибками", () => {
    const taught = createBook(data as never, COURSES).taught!;
    const chess = new Chess();
    for (const san of "d4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3".split(" ")) chess.move(san);
    expect(taught(positionKey(chess.fen()))).toBe(true);
    chess.move("Bxb4");
    expect(taught(positionKey(chess.fen()))).toBe(false);
  });
  it("незнакомая позиция не книжная", () => {
    expect(book.has(positionKey("4k3/8/8/8/8/8/8/4K3 w - - 0 1"))).toBe(false);
  });
});

describe("факты не выдумывают материал", () => {
  it("вскрытое нападение: называет ход и фигуру под боем", async () => {
    const { notes } = await mistake("2kr2r1/1ppq4/p1pb3p/4p2b/2P1N3/P6P/1PQ2PPK/R4RN1 b - - 0 20", "d7f5");
    expect(notes[0]).toBe("Я отвечу: конь бьёт на d6 с шахом. Откроется линия, и под боем окажется ферзь f5.");
  });
  it("проходная пешка: говорит о превращении, а не о выигрыше ферзя", async () => {
    const { notes } = await mistake("8/8/5k1p/K7/2P1p3/8/7P/8 w - - 0 44", "a5b6");
    expect(notes[0]).toBe("Я отвечу: пешка e3, и моя пешка пройдёт в ферзи.");
  });
  it("не обещает ладью, когда ладей на доске нет", async () => {
    const { notes } = await mistake("8/1b6/4N1KP/8/2pp4/2k3P1/8/8 w - - 0 62", "h6h7");
    expect(notes.join(" ")).not.toContain("ладь");
  });
  it("после взятия не говорит, что фигуру можно было забрать", async () => {
    const { notes } = await mistake("8/8/1R3pkp/1pP5/1P3PKP/r7/8/8 w - - 2 48", "b6b5");
    expect(notes.join(" ")).not.toContain("можно было выгодно забрать");
  });
  it("неравный размен называет обе фигуры", () => {
    expect(moveNotes(moveMotifs("3qk3/8/8/8/8/8/8/3RK3 w - - 0 1", "d1d8")!)[0]).toBe("Размен выгоден: ферзя за ладью.");
  });
});
