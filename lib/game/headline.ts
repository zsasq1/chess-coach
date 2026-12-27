import { isBad } from "../engine/classify";
import type { Report, Side } from "./report";
import { coachWatched } from "./review";
import type { MoveRecord, SavedGame } from "./types";

/** Шансы ученика после каждого хода. */
const chances = (game: SavedGame): number[] => game.moves.map((move) => (game.playerColor === "w" ? move.white : 1 - move.white));

type Facts = {
  report: Omit<Report, "headline" | "mood">;
  moves: MoveRecord[];
  reason: string;
  /** Лучшие и худшие шансы ученика за партию. */
  high: number;
  low: number;
  /** Шансы ученика в самом конце. */
  last: number;
  /** Партия с другом: её решают не только ходы, но и часы, связь и нервы. */
  friend: boolean;
  /** Какую часть партии шансы держались около половины. */
  level: number;
  bad: Record<Side, number>;
  brilliant: number;
};

const poor = (cls: string | null): boolean => cls === "mistake" || cls === "blunder";
const byClock = (reason: string): boolean => /врем/i.test(reason);
const cutOff = (reason: string): boolean => reason.includes("на связи");
const fine = (cls: string | null): boolean => cls === "best" || cls === "good";

/** Третье поле — те же слова, если соперник бот или друг, а не сам тренер. */
type Case = [when: (facts: Facts) => boolean, text: string, aboutRival?: string];

/** Первый подходящий случай. Сначала редкие и яркие, в конце — на все остальные партии. */
const WIN: Case[] = [
  // Проигранную позицию красивой победой не назвать.
  [({ reason, last }) => byClock(reason) && last <= 0.35, "Победу принесли часы, а на доске было трудно. Посмотрим, где можно было сыграть сильнее."],
  [({ reason }) => cutOff(reason), "Партия оборвалась раньше времени, но посмотреть в ней есть на что."],
  [({ moves }) => moves.length < 16, "Быстрая победа! Партия короткая, но посмотреть в ней есть на что."],
  [({ low }) => low <= 0.2, "Партия висела на волоске, но победа твоя! Посмотрим, где всё перевернулось."],
  [({ brilliant }) => brilliant > 0, "Победа, да ещё и с блестящим ходом! Такую партию стоит пересмотреть."],
  [({ bad, report }) => bad.player === 0 && (report.accuracy.player ?? 0) >= 90, "Чистая победа, ни одной серьёзной ошибки. Мне было трудно!", "Чистая победа, ни одной серьёзной ошибки. Сопернику было трудно!"],
  [({ report }) => poor(report.phases.opening.player), "Дебют пошёл не по плану, но дальше игра наладилась. Начало легко подтянуть."],
  [({ report }) => (report.accuracy.player ?? 0) < (report.accuracy.coach ?? 0) - 3, "Мои ходы были точнее, но главный момент остался за тобой. Посмотрим на него!", "Ходы соперника были точнее, но главный момент остался за тобой. Посмотрим на него!"],
  [({ report }) => fine(report.phases.endgame.player), "Хорошая победа: перевес не потерян и в эндшпиле. А это умеют не все."],
  [({ bad }) => bad.coach >= 2 && bad.player >= 2, "Ошибались мы оба, но мои ошибки обошлись дороже. Победа за тобой!", "Ошибались оба, но ошибки соперника обошлись дороже. Победа за тобой!"],
  [({ report }) => fine(report.phases.tactics.player), "Победа! Тактика сегодня работала: посмотрим на лучшие удары."],
  [() => true, "Победа твоя! Посмотрим, какие ходы её принесли."],
];

const LOSS: Case[] = [
  [({ reason, last }) => byClock(reason) && last >= 0.45, "На доске всё было в порядке, подвели часы. Посмотрим, где можно было решать быстрее."],
  [({ reason }) => cutOff(reason), "Партия оборвалась раньше времени, но посмотреть в ней есть на что."],
  [({ friend, reason, last }) => friend && reason.includes("сдачей") && last >= 0.45, "Сдаваться было рано: на доске ещё всё держалось. Посмотрим, чем можно было продолжить."],
  [({ moves }) => moves.length < 16, "Партия вышла короткой. Разберём начало, и в следующий раз будет легче."],
  [({ high }) => high >= 0.85, "Победа была совсем рядом! Найдём ход, после которого она ушла."],
  [({ bad }) => bad.player === 0, "Грубых ошибок не было: перевес уходил понемногу. Посмотрим, на каких ходах."],
  [({ bad }) => bad.player === 1, "Почти всё решила одна ошибка. Остальная партия была крепкой."],
  [({ report }) => poor(report.phases.opening.player) && !poor(report.phases.strategy.player), "Дебют пошёл не по плану, но это легко исправить небольшим разбором."],
  [({ report }) => poor(report.phases.endgame.player) && !poor(report.phases.opening.player), "Начало было неплохим, а вот в эндшпиле не хватило точности. Это дело тренировки."],
  [({ report }) => fine(report.phases.opening.player) && poor(report.phases.tactics.player), "Дебют хороший! Дальше помешала тактика: посмотрим, какие угрозы остались незамеченными."],
  [({ report }) => poor(report.phases.tactics.player), "Партию решила тактика. Посмотрим на угрозы, которые можно заметить заранее."],
  [({ report, level }) => level >= 0.5 && (report.accuracy.player ?? 0) >= (report.accuracy.coach ?? 0) - 3, "Борьба была почти равной, решили мелочи. Поищем их вместе."],
  [() => true, "Партия непростая, но полезная. Начнём с самых важных ходов."],
];

const DRAW: Case[] = [
  [({ reason, high }) => reason.startsWith("Пат") && high >= 0.85, "Обидный пат: перевес был твой. Посмотрим, как оставить королю соперника ход."],
  [({ high, low }) => high >= 0.85 && low <= 0.15, "Вот это качели! Выиграть могли мы оба, а вышла ничья.", "Вот это качели! Выиграть могли оба, а вышла ничья."],
  [({ high }) => high >= 0.85, "Ничья, хотя до победы было рукой подать. Найдём, где её можно было взять."],
  [({ low }) => low <= 0.15, "Ничья из очень трудной позиции. Отличная защита!"],
  [({ high, low }) => high < 0.72 && low > 0.28, "Ровная партия: никто не получил большого перевеса."],
  [() => true, "Боевая ничья. Посмотрим, где можно было сыграть на победу."],
];

/** Осталось без оценки больше этого — о ходе партии судить рано. */
const UNKNOWN = { moves: 2, share: 0.2 };

export function headlineOf(game: SavedGame, report: Facts["report"]): string {
  const points = chances(game);
  // «Неточность» с объяснением — отданная фигура: такую партию чистой не назвать.
  const count = (side: Side) => game.moves.filter(({ by, cls, notes }) => by === side && cls && (isBad(cls) || (cls === "inaccuracy" && notes?.length))).length;
  const facts: Facts = {
    report, moves: game.moves, reason: game.reason ?? "",
    high: Math.max(...points), low: Math.min(...points), last: points.at(-1) ?? 0.5, friend: Boolean(game.friend),
    level: points.filter((point) => point > 0.3 && point < 0.7).length / points.length,
    bad: { player: count("player"), coach: count("coach") },
    brilliant: report.counts.player.brilliant ?? 0,
  };
  if (!game.outcome) return "Партия ещё не закончена, но посмотреть уже есть на что.";
  const cases = { win: WIN, loss: LOSS, draw: DRAW }[game.outcome];
  const unknown = game.moves.filter(({ cls }) => !cls).length;
  // Движок не досмотрел партию: «грубых ошибок не было» прозвучало бы неправдой. Остаются слова на все случаи.
  // А у хода в партии с другом до оценки стоит равенство: «сдаваться было рано» он сказал бы и в разбитой позиции.
  const blind = game.friend ? unknown > 0 : unknown > UNKNOWN.moves && unknown > game.moves.length * UNKNOWN.share;
  const [, text, aboutRival] = blind ? cases.at(-1)! : cases.find(([when]) => when(facts))!;
  return (coachWatched(game) && aboutRival) || text;
}
