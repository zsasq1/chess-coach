import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { lineToMoves, moveFromUci, spokenMove, toUci } from "../chess/notation";
import { other, PIECE, plural, VALUE } from "../chess/pieces";
import { exchangeGain, hangingPieces, lineOutcome, material, moveMotifs, piecesOf, targetsOf, type LinePiece, type MoveMotifs, type Placed } from "../chess/tactics";
import { CLASS_LABEL, type MoveClass } from "../engine/classify";
import type { EngineLine } from "../engine/uci";
import { skillOfMove } from "../game/skills";
import { gainWords, leftHanging, mateWords } from "./facts";

/** Кто ходит. Тренер говорит о своих ходах «я», о ходах ученика — «ты», без рода. */
export type Mover = "player" | "coach";

const cap = (text: string): string => text[0].toUpperCase() + text.slice(1);
const at = (p: { type: PieceSymbol; square: string }, form: "nom" | "acc" = "nom"): string => `${PIECE[p.type][form]} ${p.square}`;
const list = (names: string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} и ${names.at(-1)}`);
const opposite = (by: Mover): Mover => (by === "player" ? "coach" : "player");
/** Слово для ученика и слово для его соперника. */
const who = (by: Mover, you: string, me: string): string => (by === "player" ? you : me);

const OWN = {
  player: { nom: ["твой", "твоя"], acc: ["твоего", "твою"], ins: ["твоим", "твоей"], dat: ["твоему", "твоей"] },
  coach: { nom: ["мой", "моя"], acc: ["моего", "мою"], ins: ["моим", "моей"], dat: ["моему", "моей"] },
} as const;

/** Слова о сопернике. Играет тренер — он говорит «я», играет бот или друг (bot) — «соперник»: имя пришлось бы склонять, а род — угадывать. */
const voice = (bot = false) => ({
  me: (coach: string, rival: string): string => (bot ? rival : coach),
  /** «Твой конь», «мой конь f6», «конь соперника на f6». */
  own: (by: Mover, type: PieceSymbol, form: keyof (typeof OWN)["player"], square = ""): string =>
    bot && by === "coach"
      ? `${PIECE[type][form]} соперника${square && ` на ${square}`}`
      : `${OWN[by][form][PIECE[type].fem ? 1 : 0]} ${PIECE[type][form]}${square && ` ${square}`}`,
});
type Voice = ReturnType<typeof voice>;

/** «Конь f3», «Ферзь бьёт на f7», «d4», «b1, новый ферзь». */
export function moveTitle(move: Move): string {
  const mate = move.san.includes("#") ? ", мат" : "";
  if (move.promotion) return `${move.captured ? `Пешка бьёт на ${move.to}` : move.to}, ${PIECE[move.promotion].fem ? "новая" : "новый"} ${PIECE[move.promotion].nom}${mate}`;
  if (move.piece === "p" && !move.captured) return `${move.to}${mate}`;
  return `${cap(spokenMove(move))}${mate}`;
}

export const stepTitle = (move: Move, cls: MoveClass | null): string => (cls ? `${moveTitle(move)} — ${CLASS_LABEL[cls].toLowerCase()}` : moveTitle(move));

export type Told = {
  fen: string;
  uci: string;
  by: Mover;
  /** Ход соперника перед этим. */
  previous?: Move | null;
  cls?: MoveClass | null;
  /** Оценка после хода: «1.3», «М4», «мат». */
  score?: string;
  /** Шансы того, кто ходил, после хода. */
  points?: number;
  /** Соперник — бот или друг. */
  bot?: boolean;
};

const evenly = (points: number, by: Mover, { me }: Voice): string =>
  points >= 0.93 ? who(by, "позиция всё равно выиграна у тебя", me("позиция всё равно выиграна у меня", "всё равно выигрывает"))
  : points >= 0.72 ? who(by, "перевес всё равно у тебя", me("перевес всё равно у меня", "сохраняет перевес"))
  : points >= 0.57 ? who(by, "играть всё равно легче тебе", me("играть всё равно легче мне", "сохраняет небольшой перевес"))
  : points >= 0.43 ? "позиция всё равно равная"
  : "это лучшее, что здесь есть";

function pinWords(pin: LinePiece): string {
  const front = at(pin.front);
  return pin.behind.type === "k"
    ? `Связка: ${front} прикрывает короля и не может уйти.`
    : `Связка: если ${front} уйдёт, под боем окажется ${at(pin.behind)}.`;
}

function captureWords(m: MoveMotifs, by: Mover, previous: Move | null | undefined, before: Chess, { me, own }: Voice): string | null {
  const { move } = m;
  const took = move.captured!;
  const verb = who(by, "Ты забираешь", me("Я забираю", "Соперник забирает"));
  const enemy = opposite(by);
  const lead = material(before, move.color) - material(before, other(move.color));
  if (previous?.captured && previous.to === move.to) {
    const gain = m.captureGain - VALUE[previous.captured];
    if (gain === 0) return `${verb} в ответ, и размен выходит равным.`;
    return gain > 0 ? `${verb} в ответ${who(by, ", и размен выходит в твою пользу", me(", и размен выходит в мою пользу", " с выгодой"))}.` : `${verb} в ответ и ${who(by, "отыгрываешь", me("отыгрываю", "отыгрывает"))} часть потерянного.`;
  }
  if (m.captureGain >= VALUE[took]) {
    const undefended = before.attackers(move.to, other(move.color)).length === 0;
    const back = lead < 0 ? `${who(by, "Ты отыгрываешь", me("Я отыгрываю", "Соперник отыгрывает"))} ${PIECE[took].acc}` : `${verb} ${own(enemy, took, "acc")}`;
    return undefended ? `${back}: ${PIECE[took].fem ? "она стояла" : "он стоял"} без защиты.` : `${back}, и брать в ответ ${who(by, me("мне", "сопернику"), "тебе")} невыгодно.`;
  }
  if (m.captureGain === 0 && VALUE[took] === VALUE[move.piece]) {
    if (took === "p") return "Размен пешек.";
    const pair = took === move.piece ? `${PIECE[took].nom} на ${PIECE[took].acc}` : `${own(by, move.piece, "nom")} на ${own(enemy, took, "acc")}`;
    return `Равный размен: ${pair}.${lead >= 3 ? " С лишним материалом менять фигуры полезно." : ""}`;
  }
  if (m.captureGain > 0) {
    return VALUE[took] - m.captureGain === VALUE[move.piece]
      ? `Выгодный размен: ${own(enemy, took, "nom")} дороже, чем ${own(by, move.piece, "nom")}.`
      : `Размен выходит в ${who(by, "твою пользу", me("мою пользу", "пользу соперника"))}.`;
  }
  return null;
}

/** На что ещё смотрит фигура после спокойного хода: слабая пешка соперника или своя, которой нужна защита. */
function sideJob({ move }: MoveMotifs): string {
  const after = new Chess(move.after);
  const rescued = hangingPieces(move.before, move.color).find(
    (p) => p.square !== move.from && after.attackers(p.square, move.color).includes(move.to) && exchangeGain(move.after, p.square, other(move.color)) === 0,
  );
  if (rescued) return ` и защищает ${at(rescued, "acc")}`;
  const already = new Set(targetsOf(new Chess(move.before), move.from).map((p) => p.square));
  const targets = targetsOf(after, move.to).filter((p) => p.type === "p" && !already.has(p.square) && exchangeGain(move.after, p.square, move.color) > 0);
  if (targets.length > 1) return ` и нападает сразу на пешки ${list(targets.map((p) => p.square))}`;
  if (targets.length) return ` и нападает на ${at(targets[0], "acc")}`;
  const before = new Chess(move.before);
  const helped = piecesOf(after, move.color).find(
    (p) => VALUE[p.type] >= 3 && p.type !== "k" && p.square !== move.to && after.attackers(p.square, move.color).includes(move.to) &&
      !before.attackers(p.square, move.color).includes(move.from) && after.attackers(p.square, other(move.color)).length > 0,
  );
  return helped ? ` и поддерживает ${at(helped, "acc")}` : "";
}

/** Против голого короля говорить о чужих пешках нечего. */
const facesPawns = ({ after, color }: Move): boolean => piecesOf(new Chess(after), other(color)).some(({ type }) => type === "p");

const SKILL_WORDS: Record<string, (move: Move, by: Mover, voice: Voice) => string> = {
  opposition: (_, by, { me }) => `Короли встали друг против друга, и ходить ${who(by, me("мне", "сопернику"), "тебе")}. Кто-то должен уступить дорогу.`,
  outpost: (move, by, { me }) => `Конь встаёт прочно: пешка его держит${facesPawns(move) ? `, и ${who(by, me("моим пешкам", "пешкам соперника"), "твоим пешкам")} его не прогнать` : ""}.`,
  rookbehind: () => "Ладья встаёт позади проходной пешки: там она сильнее всего.",
  seventh: (move, by, { me }) => `Ладья прорывается на предпоследнюю линию${facesPawns(move) ? `, к ${who(by, me("моим пешкам", "пешкам соперника"), "твоим пешкам")}` : ""}.`,
  double: (move) => `Ладьи встали друг за другом и вместе давят по линии ${move.to[0]}.`,
  blockade: (_, by, { me }) => `Проходная пешка упёрлась: ${who(by, "твоя фигура", me("моя фигура", "фигура соперника"))} встала прямо перед ней.`,
  passed: (move, by, { me }) => `Проходная пешка идёт вперёд${facesPawns(move) ? `: ${who(by, me("мои пешки", "пешки соперника"), "твои пешки")} её уже не остановят` : ", к последней линии"}.`,
  king: () => "Король выходит ближе к центру: в эндшпиле это сильная фигура.",
  connect: () => "Между ладьями больше никого нет: теперь они защищают друг друга.",
};

/** Что ход делает на доске: одно-два предложения, самое важное первым. null — ничего приметного. */
export function moveWords({ fen, uci, by, previous, cls, score, points = 0.5, bot }: Told): string | null {
  const words = voice(bot);
  const { me, own } = words;
  const m = moveMotifs(fen, uci)!;
  const { move } = m;
  const before = new Chess(fen);
  const after = new Chess(move.after);
  const enemy = opposite(by);
  const type = move.promotion ?? move.piece;
  const mover = PIECE[type].nom;

  if (m.mate) return `${who(by, `Мат! ${me("Моему королю", "Королю соперника")}`, "Мат. Твоему королю")} некуда отступить.`;
  const recapture = Boolean(previous?.captured && move.captured && previous.to === move.to);
  const takeable = m.sacrifice >= 1 && after.moves({ verbose: true }).some((reply) => reply.to === move.to);
  if (cls === "brilliant" || ((points >= 0.43 || cls === "best") && takeable && VALUE[type] >= 3 && !recapture)) {
    const gift = `${who(by, "Ты отдаёшь", me("Я отдаю", "Соперник отдаёт"))} ${PIECE[type].acc}${move.captured ? ` за ${PIECE[move.captured].acc}` : ""}`;
    if (score?.startsWith("М") && points > 0.5) return `${gift}, и от мата ${who(by, me("мне", "сопернику"), "тебе")} уже не уйти.`;
    return `${gift}, но ${evenly(points, by, words)}.${cls === "brilliant" ? " Верная жертва!" : ""}`;
  }
  if (m.promotes) return `Пешка прошла всю доску и стала ${PIECE[move.promotion!].ins}.`;
  const left = points > 0.99 && /^М\d/.test(score ?? "") ? Number(score!.slice(1)) : 0;
  if (left && m.check) return `Шах! До мата остаётся ${left} ${plural(left, "ход", "хода", "ходов")}.`;
  if (m.fork.length) return `Вилка: ${mover} нападает сразу на ${list(m.fork.map((p) => at(p, "acc")))}.`;
  if (m.skewer) return `Сквозной удар: ${at(m.skewer.front)} уйдёт, и под боем останется ${at(m.skewer.behind)}.`;
  const checks = m.discovered.find((p) => p.type === "k");
  if (checks) return "Вскрытый шах: фигура ушла, и открылась линия на короля.";
  const capture = move.captured && captureWords(m, by, previous, before, words);
  const taken = capture ? fit(capture, m.check && "И это шах!") : m.check && takeable ? `Шах, но ${PIECE[type].acc} можно забрать.` : null;
  if (taken && m.captureGain > 0) return taken;
  if (m.discovered.length) return `Линия открылась, и теперь под боем ${list(m.discovered.map((p) => at(p)))}.`;
  if (m.pin) return pinWords(m.pin);
  if (taken) return taken;
  if (m.castles) return "Король уходит из центра, а ладья вступает в игру.";

  if (before.isCheck()) return move.piece === "k" ? "Король уходит от шаха." : `${cap(mover)} закрывает короля от шаха.`;
  const target = m.attacks && `нападает на ${own(enemy, m.attacks.type, "acc", m.attacks.square)}`;
  const skill = skillOfMove(fen, uci, { previous, sound: false });
  if (skill === "openfile") return `Ладья встаёт на открытую линию ${move.to[0]}${target ? ` и ${target}` : ": там нет пешек, и ей просторно"}.`;
  if (skill && SKILL_WORDS[skill]) return SKILL_WORDS[skill](move, by, words);
  if (m.rescues) {
    if (m.rescues.square === move.from) return `${cap(own(by, move.piece, "nom"))} уходит из-под боя${target ? ` и сам${PIECE[move.piece].fem ? "а" : ""} ${target}` : ""}.`;
    return `Теперь ${own(by, m.rescues.type, "nom", m.rescues.square)} в безопасности.`;
  }
  const home = m.develops && /^[bcfg]/.test(move.from) && before.moveNumber() <= 15;
  if (home) return `${cap(PIECE[move.piece].nom)} выходит в игру${target ? ` и сразу ${target}` : sideJob(m)}.`;
  if (target) return `${cap(mover)} ${target}.`;
  if (move.piece === "p" && before.moveNumber() <= 10 && m.center) {
    if (/^[c]/.test(move.to)) return "Пешка давит на центр сбоку.";
    const back = move.color === "w" ? "1" : "8";
    const opened = ([["f", "b"], ["d", "q"], ["c", "b"]] as const).filter(
      ([file, piece]) => (move.from[0] === "e" ? file !== "c" : file === "c") && before.get(`${file}${back}` as Square)?.type === piece,
    );
    const free = list(opened.map(([, piece]) => PIECE[piece].dat));
    return move.from[1] === (move.color === "w" ? "2" : "7") && free ? `Пешка занимает центр и открывает дорогу ${free}.` : "Пешка борется за центр.";
  }
  if (m.check) return "Шах, и на него нужно отвечать сразу.";
  const job = sideJob(m);
  if (job) return `${cap(mover)}${job.replace(/^ и/, "")}.`;
  return null;
}

/** Спокойный ход, о котором доска ничего особенного не говорит. В заголовке уже стоит «e4 — хороший ход», поэтому оценку не повторяем. */
const QUIET: Partial<Record<MoveClass, string[]>> = {
  great: ["Спокойный с виду ход, но только он здесь и держит игру."],
  tricky: ["Ход неприметный, но сильнее здесь не было."],
  best: ["Спокойно и точно, без спешки.", "Ничего лишнего, всё по делу.", "С виду тихо, но именно это здесь и нужно."],
  excellent: ["Позиция ничего не теряет.", "Самый сильный был лишь чуточку лучше.", "Надёжно, придраться не к чему."],
  good: ["Чуть слабее лучшего, но ничего не портит.", "Было и посильнее, но играть так можно."],
  book: ["Так играли до нас тысячи раз.", "Проверено временем."],
  forced: ["Тут и думать не пришлось."],
};
const LOST = {
  player: ["Позиция трудная, но ход ничего не портит.", "Защищаться здесь уже непросто.", "Позиция трудная. Самое время расставлять мне ловушки."],
  coach: ["Моя позиция уже трудная.", "Спасти партию мне здесь почти нечем.", "Я проигрываю, но ещё поборюсь."],
};
const LOST_TO_BOT = {
  player: [LOST.player[0], LOST.player[1], "Позиция трудная. Самое время расставлять ловушки."],
  coach: ["Позиция соперника уже трудная.", "Спасти партию сопернику здесь почти нечем.", "Соперник проигрывает, но ещё борется."],
};

const TAIL: Partial<Record<MoveClass, string>> = {
  great: "Другие ходы заметно слабее.",
  tricky: "А ведь другой ход выглядел выгоднее.",
};

/** На телефоне помещается четыре строки. */
export const TEXT_LIMIT = 125;
export const fit = (...parts: (string | null | undefined | false)[]): string =>
  parts.reduce<string>((text, part) => (!part ? text : !text ? part : text.length + part.length < TEXT_LIMIT ? `${text} ${part}` : text), "");

const pickBy = <T>(options: T[], seed: number): T => options[seed % options.length];

export function goodWords(told: Told, seed: number): string {
  const cls = told.cls ?? "good";
  const words = moveWords(told);
  if (!words) return pickBy((told.points ?? 0.5) < 0.05 && cls !== "forced" ? (told.bot ? LOST_TO_BOT : LOST)[told.by] : (QUIET[cls] ?? QUIET.good!), seed);
  if (cls === "forced" && !words.startsWith("Мат")) return "Тут и думать не пришлось.";
  return fit(words, !words.startsWith("Мат") && TAIL[cls]);
}

/** Чем ответила другая сторона: «Теперь мой ферзь нападает…». Годится, только если ответ на что-то нападает или что-то забирает. */
function answerWords(answer: Told): string | null {
  const words = moveWords(answer);
  const m = moveMotifs(answer.fen, answer.uci)!;
  if (!words || !(m.move.captured || m.check || m.promotes || m.pin || m.skewer || m.discovered.length || words.includes("нападает"))) return null;
  const name = `${cap(PIECE[m.move.piece].nom)} `;
  return words.startsWith(name) ? `Теперь ${voice(answer.bot).own(answer.by, m.move.piece, "nom")} ${words.slice(name.length)}` : words;
}

/** Неточность: намекаем, в чём был смысл лучшего хода, но сам ход не называем. answer — сильный ответ соперника, если он был. */
export function slackWords(told: Told, best: string | null, seed: number, answer: Told | null, missedMate: number): string {
  const { fen, uci, by, bot } = told;
  const { me } = voice(bot);
  const start = pickBy(
    by === "player"
      ? ["Почти то, что нужно.", "Не страшно, но можно точнее.", "Чуть-чуть мимо."]
      : [me("Тут я сыграл неточно.", "Соперник играет неточно."), me("Не лучший мой ход.", "Не лучший ход соперника."), "Можно было и точнее."],
    seed,
  );
  if (missedMate) return `${start} Здесь был ${mateWords(missedMate)}.`;
  const m = best && best !== uci ? moveMotifs(fen, best) : null;
  if (!m) return `${start} ${who(by, "Твои шансы", me("Мои шансы", "Шансы соперника"))} стали чуть меньше.`;
  return fit(start, hintWords(m, moveFromUci(fen, uci)!, who(by, "У тебя", me("У меня", "У соперника")), (answer && answerWords(answer)) || null));
}

/** Чем был хорош лучший ход, без его названия. has — у кого он был: «У тебя». */
function hintWords(best: MoveMotifs, played: Move, has: string, answer: string | null): string {
  const { move } = best;
  const early = new Chess(move.before).moveNumber() <= 12;
  const other = (piece: PieceSymbol | undefined) => (played.captured && (played.captured === "p") === (piece === "p") ? "другую " : "");
  if (best.fork.length) return "Был ход с двойным нападением.";
  if (move.captured && played.captured && played.to === move.to) return "Забрать здесь лучше было другой фигурой.";
  if (move.captured && best.captureGain > 0) return `Стоило забрать ${other(move.captured)}${move.captured === "p" ? "пешку" : "фигуру"}.`;
  if (best.promotes) return "Пешку пора было превращать.";
  if (best.discovered.some((p) => p.type === "k")) return "Был вскрытый шах.";
  if (best.rescues && leftHanging(move.before, played)) return "Сначала стоило помочь фигуре под боем.";
  if (best.castles) return "Стоило позаботиться о короле.";
  if (move.captured && best.captureGain === 0) return move.captured === "p" ? "Стоило разменять пешки." : "Здесь был полезный размен.";
  if (best.develops && early) return "Полезнее было вывести ещё одну фигуру.";
  if (best.check) return "Сильнее было начать с шаха.";
  if (best.attacks) return "Был ход с нападением.";
  if (best.center && early) return "Полезнее было побороться за центр.";
  if (answer) return answer;
  if (move.piece === "k") return "Полезнее был ход королём.";
  if (move.piece === "p") return `Полезнее был ход ${played.piece === "p" ? "другой " : ""}пешкой.`;
  return played.piece === move.piece && played.from === move.from
    ? `Для ${PIECE[move.piece].gen} было поле получше.`
    : `${has} была фигура, которой пора найти место получше.`;
}

/** Вариант, который доска проиграет сама, и слова к нему. */
export type Story = { moves: string[]; text: string };

const MAX_PLIES = 5;

/**
 * Обрезает вариант движка на понятном месте и говорит, что в нём видно.
 * hero — тот, ради чьего успеха вариант показан, points — его шансы; line.cp и line.mate — с точки зрения того, кто ходит первым.
 * previous — ход перед вариантом: если вариант начинается со взятия в ответ, размен считается с него.
 * reply — в заголовке стоит ход перед вариантом, а не первый ход варианта.
 */
export function lineStory(fen: string, line: Pick<EngineLine, "pv" | "cp" | "mate">, hero: Mover, playerColor: Color, points: number, previous: Move | null, bot = false, reply = false): Story | null {
  const moves = lineToMoves(fen, line.pv, 8);
  if (moves.length === 0) return null;
  const heroColor = hero === "player" ? playerColor : other(playerColor);
  const by = (move: Move): Mover => (move.color === playerColor ? "player" : "coach");
  const upTo = (count: number) => moves.slice(0, count).map(toUci);

  const mate = moves.findIndex((move) => move.san.includes("#"));
  if (mate >= 0 && mate < MAX_PLIES) return { moves: upTo(mate + 1), text: mateStory(moves.slice(0, mate + 1), by, voice(bot)) };

  /** Размен закончен: следующий ход не берёт, и под боем ничего крупного нет. */
  const calm = (i: number): boolean => !moves[i + 1]?.captured && hangingPieces(moves[i].after, moves[i].color).every((p) => p.gain < 2);
  const balance = (position: string): number => material(new Chess(position), heroColor) - material(new Chess(position), other(heroColor));
  const trade = previous?.captured && moves[0].captured && previous.to === moves[0].to ? [previous] : [];
  const start = balance(trade[0]?.before ?? fen);
  const swing = (i: number): number => balance(moves[i].after) - start;

  const last = Math.min(MAX_PLIES, moves.length) - 1;
  const stops = Array.from({ length: last + 1 }, (_, i) => i).filter((i) => (i > 0 || last === 0) && calm(i));
  const best = stops.reduce<number | null>((found, i) => (found === null || swing(i) > swing(found) ? i : found), null);
  if (line.mate !== null) {
    const winner = (line.mate > 0) === (moves[0].color === playerColor) ? "тебе" : voice(bot).me("мне", "сопернику");
    const left = Math.abs(line.mate);
    return { moves: upTo(last + 1), text: `Защиты уже нет: ${winner} остаётся ${left} ${plural(left, "ход", "хода", "ходов")} до мата.` };
  }
  if (best !== null && swing(best) >= 1) return { moves: upTo(best + 1), text: gainStory(moves.slice(0, best + 1), trade, hero, heroColor, by, swing(best), voice(bot)) };

  const trick = moves.slice(0, last + 1).findIndex((move) => move.color === heroColor && moveMotifs(move.before, toUci(move))!.fork.length > 0);
  const cut = trick >= 0 ? Math.max(trick, 1) : (stops.find((i) => i >= 2) ?? best ?? last);
  // Удара нет — говорим, что делает сам ход. Но если материал всё равно теряется, хвалить размен нельзя.
  const shown = trick >= 0 ? trick : moves.findIndex((move) => move.color === heroColor);
  const promised = moves[0].captured ? moveMotifs(fen, toUci(moves[0]))!.captureGain - (trade[0] ? VALUE[trade[0].captured!] : 0) : 0;
  const sad = shown === 0 && trick < 0 && swing(cut) < Math.min(0, promised);
  const words =
    shown < 0 || shown > cut || (sad && moves[0].captured) ? null
    : moveWords({ fen: moves[shown].before, uci: toUci(moves[shown]), by: hero, previous: shown === 0 ? previous : moves[shown - 1], points, bot });
  const plain =
    swing(cut) === 0 ? "Материал не меняется."
    : sad && points < 0.5 ? `${who(hero, "Тебе", voice(bot).me("Мне", "Сопернику"))} без потерь уже не обойтись.`
    : null;
  // Без названия хода слова читались бы как похвала тому, что в заголовке.
  const told = moves[shown];
  const named = words && (reply || shown > 0) ? `${shown ? "Дальше" : "В ответ"} ${told.piece === "p" && !told.captured ? told.to : spokenMove(told)}. ${words}` : words;
  return { moves: upTo(cut + 1), text: fit(named ?? plain, `${balanceWords(points, hero, voice(bot))}.`) };
}

function mateStory(moves: Move[], by: (move: Move) => Mover, { me }: Voice): string {
  const last = moves.at(-1)!;
  const blow = `${who(by(last), "ты ставишь", me("я ставлю", "соперник ставит"))} мат ${PIECE[last.promotion ?? last.piece].ins} на ${last.to}`;
  if (moves.length === 1) return `${cap(blow)}.`;
  if (moves.length === 2) return `${cap(spokenMove(moves[0]))}, и ${blow}.`;
  if (moves.length === 3) return `Сначала ${spokenMove(moves[0])}, а потом ${blow}.`;
  return `Дальше всё решают шахи и угрозы: в конце ${blow}.`;
}

function balanceWords(points: number, hero: Mover, { me }: Voice): string {
  const [side, share] = points >= 0.5 ? [hero, points] : [opposite(hero), 1 - points];
  const whose = who(side, "тебя", me("меня", "соперника"));
  if (share >= 0.93) return `У ${whose} выигранная позиция`;
  if (share >= 0.72) return `У ${whose} заметный перевес`;
  if (share >= 0.57) return `${who(side, "Тебе", me("Мне", "Сопернику"))} играть легче`;
  return "Шансы примерно равны";
}

/** Вариант выигрывает материал: называем главный удар и то, что в итоге забрали. */
function gainStory(moves: Move[], trade: Move[], hero: Mover, color: Color, by: (move: Move) => Mover, swing: number, { me, own }: Voice): string {
  const whole = [...trade, ...moves];
  const outcome = lineOutcome(whole[0].before, whole.map(toUci), color, whole.length);
  const gain = outcome.swing === swing ? gainWords(outcome) : "материал";
  const mine = moves.filter((move) => move.color === color);
  const win = `${who(hero, "ты выигрываешь", me("я выигрываю", "соперник выигрывает"))} ${gain}`;
  const promoted = mine.find((move) => move.promotion);
  if (promoted) return `${cap(own(hero, "p", "nom"))} проходит и превращается в ${PIECE[promoted.promotion!].acc}.`;

  const captures = mine.filter((move) => move.captured);
  const hit = mine.find((move) => {
    const { fork } = moveMotifs(move.before, toUci(move))!;
    return fork.length > 0 && captures.some((take) => take !== move && take.piece === move.piece && take.from === move.to && fork.some((p) => p.square === take.to));
  });
  if (hit) {
    const { fork } = moveMotifs(hit.before, toUci(hit))!;
    const taken = captures.find((take) => take.from === hit.to && fork.some((p) => p.square === take.to))!;
    return `${cap(PIECE[hit.piece].nom)} ${hit.to} нападает сразу на ${list(fork.map((p) => at(p, "acc")))}, и ${PIECE[taken.captured!].nom} теряется.`;
  }
  const only = captures.length === 1 ? captures[0] : null;
  const clean = only && trade.length === 0 && outcome.lost.length === 0 && outcome.won.length === 1 && !moves.some((move) => move.color !== color && move.captured);
  if (clean) {
    const take = `${who(hero, "ты забираешь", me("я забираю", "соперник забирает"))} ${PIECE[only.piece].ins} ${own(opposite(hero), only.captured!, "acc", only.to)}`;
    if (only === moves[0]) return `${cap(take)}, и отыграть ${PIECE[only.captured!].fem ? "её" : "его"} не получится.`;
    const first = mine[0];
    if (only !== first) return `Сначала ${spokenMove(first)}, а потом ${take}.`;
    return `${who(by(moves[0]), "Ты отвечаешь", me("Я отвечаю", "Соперник отвечает"))}: ${spokenMove(moves[0])}, но ${take}.`;
  }
  return `${mine[0] === moves[0] ? "Сначала" : "В ответ"} ${spokenMove(mine[0])}, а в итоге ${win}.`;
}

/** Плохой ход соперника следом: ученик или тренер им пользуется. */
export function aftermath(note: string, next: { move: Move; by: Mover; cls: MoveClass | null }, bot = false): string | null {
  const strong = next.cls !== null && ["brilliant", "great", "tricky", "best", "excellent"].includes(next.cls);
  const poor = next.cls !== null && ["mistake", "miss", "blunder"].includes(next.cls);
  const about = note.includes(` ${next.move.to}`);
  if (strong && about) return next.by === "player" ? "И ты это замечаешь!" : null;
  if (poor && !about && next.by === "coach" && /я могу|я отвечу|у меня|соперник может|(?<![а-яё])у соперника/i.test(note)) return voice(bot).me("Но я этого не замечаю.", "Но это остаётся незамеченным.");
  return null;
}

export type { Placed };
