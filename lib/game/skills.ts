import { Chess, type Color, type Move, type Square } from "chess.js";
import { other, VALUE } from "../chess/pieces";
import { gamePhase, material, moveMotifs, piecesOf, type MoveMotifs, type Phase } from "../chess/tactics";

/** Навыки — хорошие шахматные привычки. За ход, который показывает навык, даётся одно очко. */
export type SkillCategory = "basics" | "opening" | "tactics" | "strategy" | "endgame";

export const SKILL_CATEGORY: Record<SkillCategory, string> = {
  basics: "Основы",
  opening: "Дебют",
  tactics: "Тактика",
  strategy: "Стратегия",
  endgame: "Эндшпиль",
};

export type Skill = {
  id: string;
  category: SkillCategory;
  title: string;
  /** Что это такое и чем полезно, одно-два простых предложения. */
  text: string;
  /** Сколько очков нужно, чтобы освоить. */
  goal: number;
  /** Позиция и ход, на которых навык виден. */
  example: { fen: string; uci: string };
};

export const SKILLS: Skill[] = [
  {
    id: "capture", category: "basics", title: "Забрать фигуру", goal: 10,
    text: "Фигура соперника стоит без защиты — её можно взять даром. Проверяй это перед каждым ходом.",
    example: { fen: "rnbqkb1r/pppp1ppp/8/4p3/4n3/2NP4/PPP2PPP/R1BQKBNR w KQkq - 0 4", uci: "c3e4" },
  },
  {
    id: "trade", category: "basics", title: "Выгодный размен", goal: 5,
    text: "Отдать фигуру подешевле и забрать подороже: например, слона за ладью.",
    example: { fen: "5rk1/ppp2ppp/8/8/8/B7/PPP2PPP/4R1K1 w - - 0 1", uci: "a3f8" },
  },
  {
    id: "escape", category: "basics", title: "Спасти фигуру", goal: 5,
    text: "На фигуру напали — она уходит туда, где её не взять.",
    example: { fen: "rnbqkbnr/ppp2ppp/3p4/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4", uci: "e5f3" },
  },
  {
    id: "protect", category: "basics", title: "Защитить фигуру", goal: 5,
    text: "Если убегать не хочется, поставь рядом защитника. Тогда за взятие сопернику придётся платить.",
    example: { fen: "4r1k1/ppp2ppp/8/8/4N3/8/PPP2PPP/6K1 w - - 0 1", uci: "f2f3" },
  },
  {
    id: "mate", category: "basics", title: "Поставить мат", goal: 5,
    text: "Королю некуда уйти от шаха, и партия окончена. Ради этого всё и начинается.",
    example: { fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 4", uci: "f3f7" },
  },
  {
    id: "develop", category: "opening", title: "Вывести фигуру", goal: 15,
    text: "В начале партии каждый ход выводит в игру новую фигуру.",
    example: { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", uci: "g1f3" },
  },
  {
    id: "center", category: "opening", title: "Занять центр", goal: 10,
    text: "Пешка в центре отнимает поля у соперника и открывает дорогу своим фигурам.",
    example: { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", uci: "e2e4" },
  },
  {
    id: "castle", category: "opening", title: "Рокировка", goal: 5,
    text: "Король прячется за пешками, а ладья вступает в игру.",
    example: { fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", uci: "e1g1" },
  },
  {
    id: "tempo", category: "opening", title: "Развитие с нападением", goal: 5,
    text: "Новая фигура выходит и сразу нападает. Сопернику приходится отвечать, а ты выигрываешь время.",
    example: { fen: "rnb1kbnr/ppp1pppp/8/3q4/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3", uci: "b1c3" },
  },
  {
    id: "connect", category: "opening", title: "Соединить ладьи", goal: 5,
    text: "Между ладьями больше никого нет, и они защищают друг друга. Значит, все фигуры уже в игре.",
    example: { fen: "r4rk1/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPP2PPP/R2Q1RK1 w - - 0 9", uci: "d1d2" },
  },
  {
    id: "fork", category: "tactics", title: "Вилка", goal: 5,
    text: "Одна фигура нападает сразу на две. Соперник успевает спасти только одну.",
    example: { fen: "r3k2r/ppp2ppp/8/3N4/8/8/PPP2PPP/4K2R w Kkq - 0 1", uci: "d5c7" },
  },
  {
    id: "pin", category: "tactics", title: "Связка", goal: 5,
    text: "Фигура соперника не может уйти: за ней стоит король или кто-то дороже.",
    example: { fen: "4k3/ppp2ppp/2n5/8/8/8/PPP2PPP/4KB2 w - - 0 1", uci: "f1b5" },
  },
  {
    id: "skewer", category: "tactics", title: "Сквозной удар", goal: 3,
    text: "Нападение на дорогую фигуру, за которой стоит ещё одна. Первая уходит, вторую забираешь.",
    example: { fen: "4r3/p7/8/4k3/8/8/PP6/1K5R w - - 0 1", uci: "h1e1" },
  },
  {
    id: "discovered", category: "tactics", title: "Вскрытое нападение", goal: 3,
    text: "Одна фигура уходит и открывает линию другой, а та уже нападает.",
    example: { fen: "4k3/pp1q1ppp/8/8/3B4/8/PP3PPP/3R2K1 w - - 0 1", uci: "d4e3" },
  },
  {
    id: "sacrifice", category: "tactics", title: "Верная жертва", goal: 3,
    text: "Отдать фигуру, чтобы получить больше: мат, атаку или фигуру подороже.",
    example: { fen: "4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16", uci: "b3b8" },
  },
  {
    id: "backrank", category: "tactics", title: "Мат на последней линии", goal: 3,
    text: "Король заперт у края доски, и ладья или ферзь ставит мат вдоль всей линии.",
    example: { fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", uci: "d1d8" },
  },
  {
    id: "openfile", category: "strategy", title: "Открытая линия", goal: 5,
    text: "На линии нет пешек, и ладья смотрит через всю доску. Там ей самое место.",
    example: { fen: "r1b2rk1/ppp2ppp/2n2n2/4p3/4P3/2N1BN2/PPP2PPP/R4RK1 w - - 0 10", uci: "a1d1" },
  },
  {
    id: "double", category: "strategy", title: "Сдвоить ладьи", goal: 3,
    text: "Две ладьи на одной линии помогают друг другу и вместе прорываются вперёд.",
    example: { fen: "2r2rk1/pp3ppp/2n5/8/8/2N5/PPPR1PPP/5RK1 w - - 0 1", uci: "f1d1" },
  },
  {
    id: "seventh", category: "strategy", title: "Прорыв ладьи", goal: 3,
    text: "Ладья встаёт на предпоследнюю линию: там она нападает на пешки и не выпускает короля.",
    example: { fen: "5rk1/pb3ppp/1p6/8/8/1P6/P4PPP/3R2K1 w - - 0 1", uci: "d1d7" },
  },
  {
    id: "outpost", category: "strategy", title: "Форпост", goal: 3,
    text: "Конь стоит на чужой половине, пешка его держит, и чужим пешкам его не прогнать.",
    example: { fen: "r2q1rk1/pp3ppp/3b4/4p3/2P1P3/2N5/PP3PPP/R2Q1RK1 w - - 0 1", uci: "c3d5" },
  },
  {
    id: "kick", category: "strategy", title: "Прогнать фигуру", goal: 5,
    text: "Пешка нападает на фигуру, и той приходится уйти с хорошего места.",
    example: { fen: "rn1qkbnr/ppp2ppp/3p4/4p3/4P1b1/5N2/PPPPBPPP/RNBQK2R w KQkq - 0 4", uci: "h2h3" },
  },
  {
    id: "simplify", category: "strategy", title: "Менять, когда больше", goal: 5,
    text: "У тебя лишняя фигура — меняй остальные. Чем меньше фигур на доске, тем заметнее перевес.",
    example: { fen: "3q1rk1/pp3ppp/8/8/8/2N5/PP3PPP/3Q1RK1 w - - 0 1", uci: "d1d8" },
  },
  {
    id: "promote", category: "endgame", title: "Новый ферзь", goal: 5,
    text: "Пешка дошла до последней линии и стала фигурой.",
    example: { fen: "8/2P5/8/5k2/8/8/6K1/8 w - - 0 1", uci: "c7c8q" },
  },
  {
    id: "passed", category: "endgame", title: "Проходная пешка", goal: 5,
    text: "Впереди и по бокам нет чужих пешек, и её некому остановить. Веди её вперёд.",
    example: { fen: "4k3/5ppp/8/8/1P6/8/5PPP/4K3 w - - 0 1", uci: "b4b5" },
  },
  {
    id: "king", category: "endgame", title: "Активный король", goal: 5,
    text: "Фигур мало, мат уже не грозит. Королю пора выходить в центр и помогать пешкам.",
    example: { fen: "6k1/pp3ppp/8/8/8/5P2/PP4PP/6K1 w - - 0 1", uci: "g1f2" },
  },
  {
    id: "opposition", category: "endgame", title: "Оппозиция", goal: 3,
    text: "Короли встали друг против друга через одно поле, и ходить сопернику. Ему придётся уступить дорогу.",
    example: { fen: "4k3/8/8/4K3/4P3/8/8/8 w - - 0 1", uci: "e5e6" },
  },
  {
    id: "rookbehind", category: "endgame", title: "Ладья позади пешки", goal: 3,
    text: "Ладья встаёт за проходной пешкой: свою она толкает вперёд, а чужую держит.",
    example: { fen: "8/5pkp/1r4p1/P7/8/6P1/5PKP/7R w - - 0 1", uci: "h1a1" },
  },
  {
    id: "blockade", category: "endgame", title: "Остановить пешку", goal: 3,
    text: "Фигура встаёт прямо перед чужой проходной, и дальше ей хода нет.",
    example: { fen: "6k1/5ppp/8/8/3p4/8/5PPP/2N3K1 w - - 0 1", uci: "c1d3" },
  },
];

type Scene = {
  before: Chess;
  after: Chess;
  move: Move;
  us: Color;
  motifs: MoveMotifs;
  phase: Phase;
  /** Чистый выигрыш взятия с учётом того, что соперник забрал ходом раньше. */
  gain: number;
  recapture: boolean;
};

const fileOf = (square: string): number => square.charCodeAt(0) - 97;
const rankOf = (square: string): number => Number(square[1]);
const squareAt = (file: number, rank: number): Square => (String.fromCharCode(97 + file) + rank) as Square;
/** Номер линии с точки зрения стороны: 1 — своя первая, 8 — чужая. */
export const rankFor = (color: Color, square: string): number => (color === "w" ? rankOf(square) : 9 - rankOf(square));

const pawns = (chess: Chess, color?: Color) => piecesOf(chess, color).filter((piece) => piece.type === "p");
const noPawns = (chess: Chess, square: string, color?: Color): boolean => pawns(chess, color).every((pawn) => pawn.square[0] !== square[0]);

/** Есть ли чужие пешки впереди на своей и соседних линиях. */
export function isPassed(chess: Chess, square: string, color: Color): boolean {
  return pawns(chess, other(color)).every(
    (pawn) => Math.abs(fileOf(pawn.square) - fileOf(square)) > 1 || rankFor(color, pawn.square) <= rankFor(color, square),
  );
}

/** Между двумя полями одной линии пусто. */
function clearBetween(chess: Chess, a: string, b: string): boolean {
  const [df, dr] = [Math.sign(fileOf(b) - fileOf(a)), Math.sign(rankOf(b) - rankOf(a))];
  for (let f = fileOf(a) + df, r = rankOf(a) + dr; squareAt(f, r) !== b; f += df, r += dr) if (chess.get(squareAt(f, r))) return false;
  return true;
}

function rooksConnected(chess: Chess, color: Color): boolean {
  const rooks = piecesOf(chess, color).filter((piece) => piece.type === "r" && rankFor(color, piece.square) === 1);
  return rooks.length === 2 && clearBetween(chess, rooks[0].square, rooks[1].square);
}

const toCentre = (square: string): number => Math.abs(fileOf(square) - 3.5) + Math.abs(rankOf(square) - 4.5);

const inOpening = ({ before }: Scene): boolean => before.moveNumber() <= 12;
const isRook = ({ move }: Scene): boolean => move.piece === "r";
const safe = ({ motifs }: Scene): boolean => motifs.sacrifice === 0;

/** От самого ценного к самому простому: за ход засчитывается первый подходящий. */
const RULES: Record<string, (scene: Scene) => boolean> = {
  backrank: ({ motifs, move, after, us }) =>
    motifs.mate && "rq".includes(after.get(move.to)!.type) && rankFor(us, move.to) === 8 && rankFor(us, after.findPiece({ type: "k", color: other(us) })[0]) === 8,
  mate: ({ motifs }) => motifs.mate,
  promote: ({ motifs }) => motifs.promotes,
  sacrifice: ({ motifs, move, after }) => VALUE[move.piece] >= 3 && motifs.sacrifice >= 2 && after.moves({ verbose: true }).some((reply) => reply.to === move.to),
  fork: ({ motifs }) => motifs.fork.length >= 2,
  skewer: ({ motifs }) => motifs.skewer !== null,
  discovered: ({ motifs }) => motifs.discovered.length > 0,
  capture: ({ motifs, move, gain }) => Boolean(move.captured && VALUE[move.captured] >= 3 && motifs.captureGain >= VALUE[move.captured] && gain >= 2),
  trade: ({ move, gain }) => Boolean(move.captured && VALUE[move.captured] >= 3 && gain >= 1),
  pin: ({ motifs }) => motifs.pin !== null,
  castle: ({ motifs }) => motifs.castles,
  opposition: ({ before, after, move, us }) => {
    if (move.piece !== "k" || piecesOf(before).some((piece) => piece.type !== "k" && piece.type !== "p") || pawns(before).length === 0) return false;
    const enemy = after.findPiece({ type: "k", color: other(us) })[0];
    const [df, dr] = [Math.abs(fileOf(enemy) - fileOf(move.to)), Math.abs(rankOf(enemy) - rankOf(move.to))];
    return (df === 0 && dr === 2) || (dr === 0 && df === 2);
  },
  outpost: ({ after, move, us }) =>
    move.piece === "n" && [5, 6].includes(rankFor(us, move.to)) &&
    after.attackers(move.to, us).some((square) => after.get(square)!.type === "p") &&
    pawns(after, other(us)).every((pawn) => Math.abs(fileOf(pawn.square) - fileOf(move.to)) !== 1 || rankFor(us, pawn.square) <= rankFor(us, move.to)),
  tempo: (scene) => inOpening(scene) && scene.motifs.develops && scene.motifs.attacks !== null,
  escape: ({ motifs, move }) => !move.captured && motifs.rescues?.square === move.from,
  protect: ({ motifs, move }) => !move.captured && motifs.rescues !== null && motifs.rescues.square !== move.from,
  rookbehind: (scene) => {
    const { after, move, us, phase } = scene;
    if (!isRook(scene) || phase !== "endgame" || !safe(scene) || move.from[0] === move.to[0]) return false;
    return pawns(after).some(
      (pawn) => pawn.square[0] === move.to[0] && isPassed(after, pawn.square, pawn.color) && rankFor(pawn.color, move.to) < rankFor(pawn.color, pawn.square) &&
        rankFor(pawn.color, pawn.square) >= (pawn.color === us ? 4 : 5) && clearBetween(after, move.to, pawn.square),
    );
  },
  seventh: (scene) => isRook(scene) && safe(scene) && rankFor(scene.us, scene.move.to) === 7 && rankFor(scene.us, scene.move.from) !== 7,
  double: (scene) => {
    const { after, move, us } = scene;
    return isRook(scene) && safe(scene) && !move.captured && move.from[0] !== move.to[0] && noPawns(after, move.to, us) &&
      piecesOf(after, us).some((piece) => piece.type === "r" && piece.square !== move.to && piece.square[0] === move.to[0] && clearBetween(after, move.to, piece.square));
  },
  openfile: (scene) => {
    const { after, move, us, phase } = scene;
    if (!isRook(scene) || !safe(scene) || phase === "endgame" || !noPawns(after, move.to) || noPawns(after, move.from)) return false;
    // Своя фигура прямо перед ладьёй закрывает линию.
    const ahead = [1, 2, 3].map((step) => rankOf(move.to) + (us === "w" ? step : -step)).filter((rank) => rank >= 1 && rank <= 8);
    return ahead.length === 3 && ahead.every((rank) => after.get(squareAt(fileOf(move.to), rank))?.color !== us);
  },
  kick: ({ motifs, move }) => move.piece === "p" && !move.captured && motifs.attacks !== null,
  simplify: ({ motifs, move, before, us, recapture }) =>
    Boolean(move.captured && VALUE[move.captured] >= 3 && motifs.captureGain === 0 && !recapture) && material(before, us) - material(before, other(us)) >= 3,
  blockade: (scene) => {
    const { after, move, us, phase } = scene;
    if (phase !== "endgame" || move.piece === "p" || move.captured || !safe(scene)) return false;
    const pawn = squareAt(fileOf(move.to), rankOf(move.to) + (us === "w" ? 1 : -1));
    const blocked = after.get(pawn);
    return blocked?.type === "p" && blocked.color !== us && isPassed(after, pawn, other(us));
  },
  passed: (scene) =>
    scene.phase === "endgame" && scene.move.piece === "p" && safe(scene) && rankFor(scene.us, scene.move.to) >= 5 && isPassed(scene.after, scene.move.to, scene.us),
  king: ({ before, move, phase }) =>
    phase === "endgame" && move.piece === "k" && !move.captured && !before.isCheck() && piecesOf(before).every((piece) => piece.type !== "q") && toCentre(move.to) < toCentre(move.from),
  connect: (scene) => scene.phase !== "endgame" && safe(scene) && !scene.move.captured && !rooksConnected(scene.before, scene.us) && rooksConnected(scene.after, scene.us),
  develop: (scene) => inOpening(scene) && safe(scene) && scene.motifs.develops && /^[bcfg]/.test(scene.move.from) && !scene.move.captured,
  center: (scene) => inOpening(scene) && safe(scene) && scene.move.piece === "p" && /^[de][45]$/.test(scene.move.to) && !scene.move.captured,
};

type SkillContext = {
  /** Ход соперника перед этим: взять в ответ — не то же, что забрать даром. */
  previous?: Move | null;
  /** Движок подтвердил, что отдать фигуру здесь верно. */
  sound?: boolean;
  /** Уже посчитанные приметы хода, чтобы не считать дважды. */
  motifs?: MoveMotifs | null;
};

/** Чем меньше, тем ценнее навык: когда ходов с навыками много, остаются самые ценные. */
export const skillRank = (id: string): number => Object.keys(RULES).indexOf(id);

/** Какой навык показывает ход. Движок не нужен: всё видно на доске. */
export function skillOfMove(fen: string, uci: string, { previous, sound = true, motifs = moveMotifs(fen, uci) }: SkillContext = {}): string | null {
  if (!motifs) return null;
  const { move } = motifs;
  const before = new Chess(fen);
  const recapture = Boolean(previous?.captured && move.captured && previous.to === move.to);
  const scene: Scene = {
    before, after: new Chess(move.after), move, motifs, recapture,
    us: move.color, phase: gamePhase(before),
    gain: motifs.captureGain - (recapture ? VALUE[previous!.captured!] : 0),
  };
  return Object.keys(RULES).find((id) => (sound || id !== "sacrifice") && RULES[id](scene)) ?? null;
}

export const skillOf = (id: string): Skill => SKILLS.find((skill) => skill.id === id)!;

/** Сколько очков набрано за все партии. claimed — партии, которые уже посчитаны. */
export type SkillProgress = { points: Record<string, number>; claimed: string[] };

export type SkillClaim = { gameId: string; points: Record<string, number> };

/** Прибавляет очки за партию, если её ещё не считали. */
export function addPoints(progress: SkillProgress | null, claim?: SkillClaim): SkillProgress {
  const { points, claimed } = progress ?? { points: {}, claimed: [] };
  if (!claim || claimed.includes(claim.gameId)) return { points, claimed };
  const next = { ...points };
  for (const [skill, count] of Object.entries(claim.points)) next[skill] = (next[skill] ?? 0) + count;
  return { points: next, claimed: [...claimed, claim.gameId] };
}
