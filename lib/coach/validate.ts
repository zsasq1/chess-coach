import { Chess, type PieceSymbol } from "chess.js";
import { withTurn } from "../chess/tactics";
import { other } from "../chess/pieces";

const STEMS: [RegExp, PieceSymbol][] = [
  [/^корол/, "k"],
  [/^ферз/, "q"],
  [/^лад/, "r"],
  [/^слон/, "b"],
  [/^кон/, "n"],
  [/^пеш/, "p"],
];
const LATIN: Record<string, PieceSymbol> = { K: "k", Q: "q", R: "r", B: "b", N: "n" };
const CYRILLIC: Record<string, string> = { а: "a", с: "c", е: "e", А: "a", С: "c", Е: "e" };

const NAMED =
  /(корол[а-яё]*|ферз[а-яё]*|лад[а-яё]*|слон[а-яё]*|кон(?:ь|я|ю|[её]м|е|и|ей|ям|ями|ях)|пеш[а-яё]*)\s+(?:(?:на|с|бь[её]т|бер[её]т|забирает|ид[её]т|вста[её]т|стоит|стоят|поле|поля|x|х)\s+)*([a-h][1-8])/giu;
const SAN = /(?<![A-Za-z])([KQRBN])[a-h]?[1-8]?x?([a-h][1-8])/g;

/** Кириллические «а», «с», «е» перед цифрой превращаем в латинские: «е4» → «e4». */
export function normalizeText(text: string): string {
  return text
    .replace(/(?<![а-яёА-ЯЁA-Za-z])([асеАСЕ])(?=[1-8](?!\d))/gu, (letter) => CYRILLIC[letter])
    .replace(/[*_`#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function mentions(text: string): { piece: PieceSymbol; square: string }[] {
  const found: { piece: PieceSymbol; square: string }[] = [];
  for (const match of text.matchAll(NAMED)) {
    const stem = STEMS.find(([pattern]) => pattern.test(match[1].toLowerCase()));
    if (stem) found.push({ piece: stem[1], square: match[2] });
  }
  for (const match of text.matchAll(SAN)) found.push({ piece: LATIN[match[1]], square: match[2] });
  return found;
}

/** Какие пары «фигура + поле» вообще возможны: фигура там стоит или может туда пойти. */
export function possibleMentions(fens: string[]): Set<string> {
  const possible = new Set<string>();
  for (const fen of fens) {
    const chess = new Chess(fen);
    for (const row of chess.board()) for (const p of row) if (p) possible.add(p.type + p.square);
    for (const side of [chess, withTurn(fen, other(chess.turn()))]) {
      side?.moves({ verbose: true }).forEach((m) => {
        possible.add(m.piece + m.to);
        if (m.promotion) possible.add(m.promotion + m.to);
      });
    }
  }
  return possible;
}

export type Verdict = { ok: true; text: string } | { ok: false; reason: string };

export function validateComment(
  raw: string,
  options: { fens: string[]; secret?: { piece: string; to: string } | null; known?: string; maxLength?: number },
): Verdict {
  const text = normalizeText(raw);
  if (!text) return { ok: false, reason: "пустой ответ" };
  if (text.length > (options.maxLength ?? 420)) return { ok: false, reason: "слишком длинно" };
  if (!/[а-яё]/i.test(text)) return { ok: false, reason: "ответ не на русском" };
  const possible = possibleMentions(options.fens);
  const wrong = mentions(text).find((m) => !possible.has(m.piece + m.square));
  if (wrong) return { ok: false, reason: `на поле ${wrong.square} такой фигуры нет и быть не может` };
  const { secret } = options;
  if (secret && text.includes(secret.to) && !options.known?.includes(secret.to)) {
    return { ok: false, reason: "раскрыт лучший ход" };
  }
  return { ok: true, text };
}
