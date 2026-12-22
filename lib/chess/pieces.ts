import type { Color, PieceSymbol } from "chess.js";

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

type Forms = { nom: string; acc: string; gen: string; ins: string; dat: string; fem: boolean };

/** Русские названия фигур в нужных падежах. */
export const PIECE: Record<PieceSymbol, Forms> = {
  p: { nom: "пешка", acc: "пешку", gen: "пешки", ins: "пешкой", dat: "пешке", fem: true },
  n: { nom: "конь", acc: "коня", gen: "коня", ins: "конём", dat: "коню", fem: false },
  b: { nom: "слон", acc: "слона", gen: "слона", ins: "слоном", dat: "слону", fem: false },
  r: { nom: "ладья", acc: "ладью", gen: "ладьи", ins: "ладьёй", dat: "ладье", fem: true },
  q: { nom: "ферзь", acc: "ферзя", gen: "ферзя", ins: "ферзём", dat: "ферзю", fem: false },
  k: { nom: "король", acc: "короля", gen: "короля", ins: "королём", dat: "королю", fem: false },
};

const FIGURINE: Record<string, string> = { K: "♚", Q: "♛", R: "♜", B: "♝", N: "♞" };

const OUTLINE: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };

/** Nf3 → ♞f3: значки понятны без знания английских букв. Контурные — для чёрных. */
export function figurine(san: string, outline = false): string {
  return san.replace(/[KQRBN]/g, (letter) => (outline ? OUTLINE : FIGURINE)[letter]);
}

export const other = (color: Color): Color => (color === "w" ? "b" : "w");

export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
