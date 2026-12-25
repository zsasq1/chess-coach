import { Chess, type Move } from "chess.js";
import { toUci } from "../chess/notation";
import { other, VALUE } from "../chess/pieces";
import { exchangeGain, hangingPieces, withTurn } from "../chess/tactics";

/** Повадка бота, для которой нет готового характера (style). */
export type Habit = {
  /** После этого хода партии повадка кончается. */
  until?: number;
  /** Уровень, на котором бот выбирает ход: любимые ходы сами меняют силу, и вместе выходит обещанный рейтинг. Без него — рейтинг. */
  level?: number;
  /**
   * Смотрит на позицию и возвращает оценку хода: насколько он боту по душе (единица — примерно втрое вероятнее).
   * loss — сколько шансов на победу он отдаёт, пешка стоит около 0,06. null — ход не любимый; если таких нет, бот ходит как обычно.
   */
  taste(before: Chess): (move: Move, loss: number) => number | null;
};

/** Одна расстановка на обе стороны: белыми Лондонская система, чёрными её отражение. Чем раньше в списке, тем важнее. */
const SETUP = {
  w: ["d2d4", "c1f4", "e2e3", "g1f3", "c2c3", "f1d3", "b1d2", "e1g1", "h2h3"],
  b: ["c7c6", "d7d5", "c8f5", "e7e6", "g8f6", "b8d7", "f8e7", "e8g8", "h7h6"],
};

/** То, что умеет любой новичок: ставить мат в один ход, превращать пешку в ферзя и не гулять королём. */
const basics = (before: Chess, { san, piece, promotion }: Move): number =>
  (san.includes("#") ? 3 : 0) - (promotion && promotion !== "q" ? 5 : 0) - (piece === "k" && !san.startsWith("O") && !before.isCheck() ? 2.5 : 0);

export const HABITS: Record<string, Habit> = {
  // Видит взятие или шах и не думает, чем ему ответят. Конём ходит охотнее всего.
  // Уже это умение хватать сильнее уровня 400, поэтому цену ходов он почти не различает.
  tyoma: {
    level: -400,
    taste: (before) => (move) =>
      basics(before, move) + (move.captured ? 0.6 : 0) + (move.san.includes("+") ? 1 : 0) + (move.piece === "n" ? 1.3 : 0),
  },
  // Сама фигур не подставляет, но что напали на неё, часто не видит.
  lida: {
    level: 320,
    taste: (before) => {
      const attacked = new Set(hangingPieces(before.fen(), before.turn()).map(({ square }) => square));
      return (move) => {
        const gives = exchangeGain(move.after, move.to, other(move.color)) - (move.captured ? VALUE[move.captured] : 0) >= 2;
        return basics(before, move) - (gives ? 1.5 : 0) - (attacked.has(move.from) ? 1.5 : 0);
      };
    },
  },
  // Выводит ферзя за пешки, а если он заперт, открывает ему дорогу.
  sonya: {
    until: 7,
    taste: (before) => {
      const us = before.turn();
      const home = us === "w" ? "d1" : "d8";
      if (before.get(home)?.type !== "q") return () => null;
      const roads = (chess: Chess | null) => chess?.moves({ square: home }).length ?? 0;
      const now = roads(before);
      return (move, loss) => {
        if (move.piece === "q") return loss <= 0.12 && (us === "w" ? Number(move.to[1]) : 9 - Number(move.to[1])) >= 3 ? 12 : null;
        if (move.piece !== "p" || loss > 0.04) return null;
        const opened = roads(withTurn(move.after, us)) - now;
        return opened >= 2 ? 2 * opened + (move.isBigPawn() ? 1.5 : 0) : null;
      };
    },
  },
  artur: {
    until: 12,
    taste: (before) => {
      const plan = SETUP[before.turn()];
      return (move, loss) => {
        const step = plan.indexOf(toUci(move));
        return step === -1 || loss > 0.05 ? null : 5 * (plan.length - step);
      };
    },
  },
  // Чужой зевок не пропускает никогда, остальное видит на свой рейтинг.
  marina: {
    level: 1250,
    taste: () => (move, loss) =>
      move.captured && loss <= 0.03 && exchangeGain(move.before, move.to, move.color) >= 2 ? 1 : null,
  },
};
