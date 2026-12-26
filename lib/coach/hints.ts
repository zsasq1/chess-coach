import { Chess, type Move } from "chess.js";
import { moveFromUci, spokenMove } from "../chess/notation";
import { other, PIECE } from "../chess/pieces";
import { lineOutcome, moveMotifs, type MoveMotifs } from "../chess/tactics";
import { expectedPoints } from "../engine/score";
import type { Analysis, EngineLine } from "../engine/uci";
import { ALIVE, gainWords, mateWords, moveNotes, type SquareArrow } from "./facts";

export type Hint = { text: string; square?: string; arrow?: SquareArrow };

/** Мат дальше трёх ходов новичку не найти: о нём не говорим, а ведём к первому ходу. */
const NEAR_MATE = 3;

/** Под шахом сначала о шахе: иначе «подумай о центре» уводит от единственного важного. */
function checkIdea(chess: Chess, move: Move): string {
  const king = chess.findPiece({ type: "k", color: move.color })[0]!;
  if (chess.moves().length === 1) return "Тебе шах, и ход здесь только один. Найди его.";
  if (chess.attackers(king, other(move.color)).includes(move.to)) return "Тебе шах. Посмотри, нельзя ли забрать фигуру, которая его даёт.";
  return move.piece === "k" ? "Тебе шах. Подумай, куда королю лучше уйти." : "Тебе шах. Подумай, чем от него закрыться.";
}

/** Что даёт лучший ход. Если выигрыш приходит позже, так и говорим: «равный размен» сбил бы с толку. */
function reward(fen: string, line: EngineLine | undefined, motifs: MoveMotifs): string | undefined {
  const { move } = motifs;
  const retaken = line?.pv[1] ? line.pv[1].slice(2, 4) === move.to : undefined;
  const [note] = moveNotes(motifs, { sound: retaken && expectedPoints(line!) >= ALIVE, retaken });
  if (motifs.mate || motifs.fork.length || motifs.skewer || motifs.promotes || motifs.captureGain >= 2) return note;
  if (line?.mate && line.mate > 1 && line.mate <= NEAR_MATE) return `Дальше ${mateWords(line.mate - 1)}.`;
  const outcome = line && lineOutcome(fen, line.pv, move.color);
  return outcome && outcome.swing >= 2 ? `Дальше можно выиграть ${gainWords(outcome)}.` : note;
}

/** Три ступени: идея, фигура, ход. Первые две не раскрывают ход. */
export function buildHints(fen: string, analysis: Analysis): Hint[] {
  const line = analysis.lines[0];
  const uci = line?.pv[0] ?? analysis.best;
  const move = uci ? moveFromUci(fen, uci) : null;
  const motifs = uci ? moveMotifs(fen, uci) : null;
  if (!move || !motifs) return [];
  const chess = new Chess(fen);

  const idea = (): string => {
    if (line?.mate === 1) return "Здесь есть мат в один ход. Проверь все шахи.";
    if (chess.isCheck()) return checkIdea(chess, move);
    if (chess.moves().length === 1) return "Ход здесь только один. Найди его.";
    if (line && line.mate !== null && line.mate > 0 && line.mate <= NEAR_MATE) return `Здесь есть ${mateWords(line.mate)}. Начни с ходов, на которые трудно ответить.`;
    if (motifs.fork.length) return "Найди ход, который нападает сразу на две фигуры.";
    if (move.captured && motifs.captureGain >= 1) return "Кое-что у меня плохо защищено. Посмотри, что можно выгодно забрать.";
    if (motifs.skewer || motifs.pin) return "Посмотри на линии и диагонали: мои фигуры стоят друг за другом.";
    if (motifs.discovered.length) return "Одна твоя фигура закрывает дорогу другой. Что будет, если её убрать?";
    if (motifs.rescues) return "Одна из твоих фигур под боем. Как ей помочь?";
    if (motifs.promotes || (move.piece === "p" && (move.color === "w" ? /[67]/ : /[23]/).test(move.to[1]))) {
      return "Вспомни, чего больше всего хочет каждая пешка.";
    }
    if (line && lineOutcome(fen, line.pv, move.color).swing >= 2) return "Здесь есть комбинация. Проверь шахи, взятия и угрозы.";
    if (motifs.castles) return "Подумай о безопасности короля.";
    if (motifs.develops) return "Не все твои фигуры в игре. Какую пора вывести?";
    if (motifs.attacks) return "Поищи ход с нападением, чтобы мне пришлось защищаться.";
    if (motifs.check) return "Проверь все шахи: один из них сейчас полезен.";
    if (motifs.center) return "Обрати внимание на центр доски.";
    if (move.captured) return "Подумай о размене.";
    if (move.piece === "p") return "Здесь хорош спокойный ход пешкой. Какую из них пора двинуть?";
    if (move.piece === "k") return "Подумай о своём короле: где ему сейчас лучше стоять?";
    return "Здесь хорош спокойный ход. Какая фигура может встать получше?";
  };

  return [
    { text: idea() },
    { text: `Присмотрись к одной фигуре: это ${PIECE[move.piece].nom} на ${move.from}.`, square: move.from },
    {
      text: [`Лучший ход здесь: ${spokenMove(move)}.`, reward(fen, line, motifs)].filter(Boolean).join(" "),
      arrow: { from: move.from, to: move.to, kind: "hint" },
    },
  ];
}
