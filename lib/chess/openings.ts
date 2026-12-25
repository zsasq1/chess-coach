import { Chess, type Color } from "chess.js";
import type { OpeningCourse } from "@/data/openings";
import { bookHash } from "./hash";
import { positionKey, toUci } from "./notation";

/** Русские названия дебютов. Чего здесь нет, показываем по-английски. */
const RUSSIAN: Record<string, string> = {
  "Sicilian Defense": "Сицилианская защита",
  "Ruy Lopez": "Испанская партия",
  "French Defense": "Французская защита",
  "Queen's Gambit": "Ферзевый гамбит",
  "Queen's Gambit Declined": "Отказанный ферзевый гамбит",
  "Queen's Gambit Accepted": "Принятый ферзевый гамбит",
  "Italian Game": "Итальянская партия",
  "English Opening": "Английское начало",
  "King's Gambit": "Королевский гамбит",
  "King's Gambit Accepted": "Принятый королевский гамбит",
  "King's Gambit Declined": "Отказанный королевский гамбит",
  "King's Indian Defense": "Староиндийская защита",
  "King's Indian Attack": "Королевская индийская атака",
  "Caro-Kann Defense": "Защита Каро-Канн",
  "Nimzo-Indian Defense": "Защита Нимцовича",
  "Queen's Pawn Game": "Дебют ферзевых пешек",
  "Semi-Slav Defense": "Полуславянская защита",
  "Slav Defense": "Славянская защита",
  "Dutch Defense": "Голландская защита",
  "Benoni Defense": "Защита Бенони",
  "Grünfeld Defense": "Защита Грюнфельда",
  "Neo-Grünfeld Defense": "Защита Грюнфельда",
  "Queen's Indian Defense": "Новоиндийская защита",
  "Bogo-Indian Defense": "Защита Боголюбова",
  "Old Indian Defense": "Старая индийская защита",
  "Indian Defense": "Индийская защита",
  "Alekhine Defense": "Защита Алехина",
  "Scotch Game": "Шотландская партия",
  "Petrov's Defense": "Русская партия",
  "Four Knights Game": "Дебют четырёх коней",
  "Three Knights Opening": "Дебют трёх коней",
  "Zukertort Opening": "Дебют Цукерторта",
  "Scandinavian Defense": "Скандинавская защита",
  "Philidor Defense": "Защита Филидора",
  "Réti Opening": "Дебют Рети",
  "Nimzowitsch Defense": "Дебют Нимцовича",
  "Vienna Game": "Венская партия",
  "Bishop's Opening": "Дебют слона",
  "Modern Defense": "Современная защита",
  "King's Pawn Game": "Открытый дебют",
  "King's Pawn Opening": "Открытый дебют",
  "King's Knight Opening": "Дебют королевского коня",
  "Van Geet Opening": "Дебют Ван Гета",
  "Catalan Opening": "Каталонское начало",
  "Pirc Defense": "Защита Пирца",
  "Bird Opening": "Дебют Бёрда",
  "Tarrasch Defense": "Защита Тарраша",
  "Polish Opening": "Дебют Сокольского",
  "Polish Defense": "Польская защита",
  "Blackmar-Diemer Gambit": "Гамбит Блэкмара-Димера",
  "Blackmar-Diemer Gambit Accepted": "Принятый гамбит Блэкмара-Димера",
  "Blackmar-Diemer Gambit Declined": "Отказанный гамбит Блэкмара-Димера",
  "Hungarian Opening": "Венгерский дебют",
  "Grob Opening": "Дебют Гроба",
  "Nimzo-Larsen Attack": "Дебют Ларсена",
  "Center Game": "Центральный дебют",
  "Center Game Accepted": "Центральный дебют",
  "Danish Gambit": "Северный гамбит",
  "Danish Gambit Accepted": "Принятый северный гамбит",
  "Danish Gambit Declined": "Отказанный северный гамбит",
  "Latvian Gambit": "Латышский гамбит",
  "Latvian Gambit Accepted": "Принятый латышский гамбит",
  "Ponziani Opening": "Дебют Понциани",
  "Rat Defense": "Современная защита",
  "Trompowsky Attack": "Атака Тромповского",
  "Benko Gambit": "Волжский гамбит",
  "Benko Gambit Accepted": "Принятый волжский гамбит",
  "Benko Gambit Declined": "Отказанный волжский гамбит",
  "Englund Gambit": "Гамбит Энглунда",
  "Richter-Veresov Attack": "Дебют Вересова",
  "Owen Defense": "Защита Оуэна",
  "English Defense": "Английская защита",
  "Torre Attack": "Атака Торре",
  "London System": "Лондонская система",
  "Rapport-Jobava System": "Лондонская система с конём c3",
  "Colle System": "Система Колле",
  "Elephant Gambit": "Центральный контргамбит",
  "Portuguese Opening": "Португальское начало",
  "Van't Kruijs Opening": "Дебют Вант-Круйса",
  "St. George Defense": "Защита Святого Георгия",
  "Mieses Opening": "Дебют Мизеса",
  "Barnes Opening": "Дебют Барнса",
  "Ware Opening": "Дебют Уэйра",
  "Anderssen's Opening": "Дебют Андерсена",
  "Saragossa Opening": "Дебют Сарагоса",
};

/** Гамбиты внутри больших дебютов: «Итальянская партия» вместо «Гамбит Эванса» сбивала бы с толку. */
const GAMBITS: Record<string, string> = {
  "Evans Gambit": "Гамбит Эванса",
  "Scotch Gambit": "Шотландский гамбит",
  "Haxo Gambit": "Шотландский гамбит",
  "Vienna Gambit": "Венский гамбит",
  "Smith-Morra Gambit": "Гамбит Морра",
  "Icelandic-Palme Gambit": "Исландский гамбит",
  "Budapest Gambit": "Будапештский гамбит",
  "Albin Countergambit": "Контргамбит Альбина",
};

export type OpeningBook = {
  has(key: string): boolean;
  /** Русское название позиции или null. */
  name(key: string): string | null;
  /** К этой позиции ведёт ход, которому учит сам тренер в разделе «Дебюты». */
  taught?(key: string): boolean;
  /** Ходы из учебных гамбитов в этой позиции. Если ход общий для нескольких вариантов, он повторяется: так он и выпадает чаще. */
  gambits?(key: string): string[];
  /** Известный гамбит, которому тренер не учит. */
  isGambit?(key: string): boolean;
};

export function russianOpening(name: string): string {
  const gambit = Object.keys(GAMBITS).find((part) => name.includes(part));
  if (gambit) return GAMBITS[gambit];
  const family = name.split(":")[0].split(", with")[0].trim();
  return RUSSIAN[family] ?? family;
}

/** Позиции после ходов ученика. Ходы соперника не берём: среди них есть и нарочные ошибки. */
function taughtPositions(courses: OpeningCourse[]): Set<string> {
  const keys = new Set<string>();
  for (const { side, lines } of courses) {
    for (const { moves } of lines) {
      const chess = new Chess();
      for (const { san } of moves) if (chess.move(san).color === side) keys.add(positionKey(chess.fen()));
    }
  }
  return keys;
}

/** Против e4 тренер учит чёрными только исландскому гамбиту, а белые редко его позволяют. Добавляем центральный контргамбит. */
const ELEPHANT = ["e4", "e5", "Nf3", "d5"];

/** Ходы того, кто предлагает гамбит: позиция → что в ней играть. */
function gambitMoves(courses: OpeningCourse[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const add = (side: Color, sans: string[]) => {
    const chess = new Chess();
    for (const san of sans) {
      const move = chess.move(san);
      const key = positionKey(move.before);
      if (move.color === side) found.set(key, [...(found.get(key) ?? []), toUci(move)]);
    }
  };
  for (const { side, lines } of courses.filter(({ gambit }) => gambit)) {
    for (const { moves } of lines) add(side, moves.map(({ san }) => san));
  }
  for (let i = 0; i < 3; i++) add("b", ELEPHANT);
  return found;
}

export function createBook(data: { names: Record<string, string>; unnamed: string[] }, courses: OpeningCourse[] = []): OpeningBook {
  const unnamed = new Set(data.unnamed);
  let taught: Set<string> | null = null;
  let gambits: Map<string, string[]> | null = null;
  return {
    isGambit: (key) => /gambit/i.test(data.names[bookHash(key)] ?? ""),
    gambits: (key) => (gambits ??= gambitMoves(courses)).get(key) ?? [],
    taught: (key) => (taught ??= taughtPositions(courses)).has(key),
    has: (key) => {
      const hash = bookHash(key);
      return hash in data.names || unnamed.has(hash);
    },
    name: (key) => {
      const name = data.names[bookHash(key)];
      return name ? russianOpening(name) : null;
    },
  };
}

let book: Promise<OpeningBook> | null = null;

/** База подгружается отдельно, чтобы не утяжелять первую загрузку страницы. */
export function loadBook(): Promise<OpeningBook> {
  book ??= Promise.all([import("@/data/openings-book.json"), import("@/data/openings")]).then(([names, { COURSES }]) => createBook(names.default as never, COURSES));
  return book;
}

/** Последнее известное название по ходу партии. */
export function openingOf(book: OpeningBook, fens: string[]): string | null {
  for (let i = fens.length - 1; i >= 0; i--) {
    const name = book.name(positionKey(fens[i]));
    if (name) return name;
  }
  return null;
}
