import { Chess, type Color } from "chess.js";
import { describe, expect, it } from "vitest";
import tasks from "@/data/board-moves.json";
import { PIECE } from "@/lib/chess/pieces";
import {
  bestKey, boardNote, EXERCISES, explainMove, isBetter, jumpCount, jumpsFrom, knightBoard, KNIGHT_JUMPS, missText, NO_BOARD, pickMoves, pickRoute, pickSquares,
  READ_PLAN, scoreText, shortestPath, SQUARES, whichPiece, type MoveKind,
} from "@/lib/training/board";

/** Случайный выбор проверяем много раз. */
const often = (check: () => void) => { for (let i = 0; i < 300; i++) check(); };
const COLORS: Color[] = ["w", "b"];

describe("найди поле", () => {
  it("двадцать разных полей, и соседние всегда из разных четвертей доски", () => {
    const quarter = (square: string) => `${square[0] > "d"}${square[1] > "4"}`;
    const met = new Set<string>();
    often(() => {
      const squares = pickSquares();
      expect(new Set(squares).size).toBe(20);
      squares.forEach((square, i) => i && expect(quarter(square), squares.join()).not.toBe(quarter(squares[i - 1])));
      for (const q of new Set(squares.map(quarter))) expect(squares.filter((square) => quarter(square) === q)).toHaveLength(5);
      squares.forEach((square) => met.add(square));
    });
    expect([...met].sort()).toEqual([...SQUARES].sort());
  });

  it("говорит, куда попал палец", () => {
    expect(missText("f3", "f6")).toBe("Это f3: буква верная, а цифра другая.");
    expect(missText("e6", "f6")).toBe("Это e6: цифра верная, а буква другая.");
    expect(missText("c2", "f6")).toMatch(/^Это c2\. /);
  });
});

describe("путь коня", () => {
  it("прыжки те же, что по правилам шахмат", () => {
    for (const square of SQUARES) {
      const moves = new Chess(knightBoard(square, "w"), { skipValidation: true }).moves({ verbose: true });
      expect(jumpsFrom(square).sort(), square).toEqual(moves.map(({ to }) => to).sort());
    }
  });

  it("путь самый короткий из всех возможных", () => {
    for (const from of SQUARES) {
      // Проверяем другим способом: волна прыжков от начала.
      let wave = new Set([from]);
      const seen = new Set(wave);
      for (let jumps = 0; wave.size; jumps++) {
        for (const to of wave) {
          const path = shortestPath(from, to);
          expect([path[0], path.at(-1), path.length - 1], `${from}–${to}`).toEqual([from, to, jumps]);
          path.slice(1).forEach((square, i) => expect(jumpsFrom(path[i])).toContain(square));
        }
        wave = new Set([...wave].flatMap(jumpsFrom).filter((square) => !seen.has(square)));
        wave.forEach((square) => seen.add(square));
      }
      expect(seen.size).toBe(64);
    }
  });

  it("шесть прыжков бывает только из угла в угол, а в угол вплотную четыре", () => {
    const far = SQUARES.flatMap((from) => SQUARES.filter((to) => jumpCount(from, to) >= 6).map((to) => `${from}${to}`));
    expect(far.sort()).toEqual(["a1h8", "a8h1", "h1a8", "h8a1"]);
    expect(jumpCount("a1", "b2")).toBe(4);
  });

  it("восемь заданий подряд от коротких к длинным, последнее из угла в угол", () => {
    const starts = new Set<string>();
    often(() => {
      const route = pickRoute();
      expect(new Set(route).size, route.join()).toBe(9);
      expect(route.slice(1).map((to, i) => jumpCount(route[i], to))).toEqual(KNIGHT_JUMPS);
      starts.add(route[0]);
    });
    expect(starts.size).toBeGreaterThan(20);
  });
});

describe("прочитай ход", () => {
  const all = COLORS.flatMap((color) =>
    (Object.keys(READ_PLAN) as MoveKind[]).flatMap((kind) => tasks[color][kind].map((task) => ({ ...task, color, kind }))),
  );
  const made = all.map((task) => ({ ...task, move: new Chess(task.fen).move(task.san, { strict: true }) }));

  it("каждый ход законный, записан верно и сделан нужной стороной", () => {
    for (const { fen, san, color, move } of made) {
      expect([move.san, move.color], fen).toEqual([san, color]);
      // Такая запись в позиции одна: ответ проверяется по ней.
      expect(new Chess(fen).moves().filter((other) => other === san), fen).toHaveLength(1);
    }
    expect(new Set(all.map(({ fen }) => fen)).size).toBe(all.length);
  });

  it("ходы разложены по видам", () => {
    const fits: Record<MoveKind, (san: string) => boolean> = {
      pawn: (san) => /^[a-h][1-8][+#]?$/.test(san),
      pawnTakes: (san) => /^[a-h]x[a-h][1-8][+#]?$/.test(san),
      piece: (san) => /^[KQRBN][a-h][1-8][+#]?$/.test(san),
      takes: (san) => /^[KQRBN]x[a-h][1-8][+#]?$/.test(san),
      castling: (san) => /^O-O(-O)?[+#]?$/.test(san),
      which: (san) => /^[QRBN][a-h1-8]x?[a-h][1-8][+#]?$/.test(san),
      promotion: (san) => /=[QRBN][+#]?$/.test(san),
    };
    for (const { kind, san } of all) expect(fits[kind](san), `${kind} ${san}`).toBe(true);
    for (const color of COLORS) {
      expect(new Set(tasks[color].castling.map(({ san }) => san.length > 4))).toEqual(new Set([true, false]));
      expect(tasks[color].promotion.some(({ san }) => san.includes("=N"))).toBe(true);
      expect(tasks[color].which.some(({ san }) => /\d/.test(whichPiece(san)))).toBe(true);
    }
  });

  it("в подходе десять разных ходов: взятия, рокировка, превращение и уточнение", () => {
    for (const color of COLORS) {
      often(() => {
        const picked = pickMoves(tasks[color]);
        expect(new Set(picked.map(({ fen }) => fen)).size).toBe(10);
        for (const [kind, count] of Object.entries(READ_PLAN)) {
          expect(picked.filter(({ fen }) => tasks[color][kind as MoveKind].some((task) => task.fen === fen)), kind).toHaveLength(count);
        }
      });
    }
  });

  it("объяснение называет фигуру и поле", () => {
    for (const { move, san } of made) {
      const text = explainMove(move);
      expect(text, san).toContain(move.san.startsWith("O") ? "рокировка" : PIECE[move.piece].nom);
      expect(text, san).toMatch(new RegExp(`(на|поле\\s—) ${move.to}\\b`));
      if (move.promotion) expect(text).toContain(`становится ${PIECE[move.promotion].ins}`);
      if (whichPiece(san)) expect(text).toMatch(new RegExp(`(вертикали|горизонтали) ${whichPiece(san)}\\.$`));
    }
    const explain = (fen: string, san: string) => explainMove(new Chess(fen).move(san));
    expect(explain("rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 3", "Nbd2")).toBe("♞\uFE0E — это конь. Его поле\u00a0— d2. Ходит тот, что на вертикали b.");
    expect(explain("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "exd5")).toBe("Без значка ходит пешка: с вертикали e бьёт на d5.");
  });
});

describe("результаты", () => {
  it("рекорд: сначала меньше ошибок, потом быстрее", () => {
    expect(isBetter({ misses: 0, seconds: 90 }, { misses: 1, seconds: 20 })).toBe(true);
    expect(isBetter({ misses: 2, seconds: 20 }, { misses: 1, seconds: 90 })).toBe(false);
    expect(isBetter({ misses: 1, seconds: 20 }, { misses: 1, seconds: 21 })).toBe(true);
    expect(isBetter({ misses: 1, seconds: 20 }, { misses: 1, seconds: 20 })).toBe(false);
  });

  it("у каждого упражнения и условия свой ключ, и сервер такие ключи принимает", () => {
    const keys = EXERCISES.flatMap(({ id }) => COLORS.flatMap((side) => [true, false].map((labels) => bestKey(id, { side, labels }))));
    expect(new Set(keys).size).toBe(12);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(20);
  });

  it("итог словами", () => {
    expect(scoreText({ misses: 0, seconds: 48 })).toBe("без ошибок, 48 с");
    expect(scoreText({ misses: 2, seconds: 65 })).toBe("2 ошибки, 1 мин 5 с");
    const score = { misses: 0, seconds: 1 };
    expect(boardNote(NO_BOARD)).toBeNull();
    expect(boardNote({ ...NO_BOARD, best: { "find-w": score, "find-b-blind": score, "read-w": score } })).toBe("Пройдено упражнений: 2 из 3");
  });
});
