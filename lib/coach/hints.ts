import { moveFromUci, spokenMove } from "../chess/notation";
import { PIECE } from "../chess/pieces";
import { lineSwing, moveMotifs } from "../chess/tactics";
import type { Analysis } from "../engine/uci";
import { mateWords, moveNotes, type SquareArrow } from "./facts";

export type Hint = { text: string; square?: string; arrow?: SquareArrow };

/** Три ступени: идея, фигура, ход. Первые две не раскрывают ход. */
export function buildHints(fen: string, analysis: Analysis): Hint[] {
  const line = analysis.lines[0];
  const uci = line?.pv[0] ?? analysis.best;
  const move = uci ? moveFromUci(fen, uci) : null;
  const motifs = uci ? moveMotifs(fen, uci) : null;
  if (!move || !motifs) return [];

  const idea = (): string => {
    if (line?.mate === 1) return "Здесь есть мат в один ход. Проверь все шахи.";
    if (line && line.mate !== null && line.mate > 0) return `Здесь есть ${mateWords(line.mate)}. Начни с ходов, на которые трудно ответить.`;
    if (motifs.fork.length) return "Найди ход, который нападает сразу на две фигуры.";
    if (move.captured && motifs.captureGain >= 1) return "Кое-что у меня плохо защищено. Посмотри, что можно выгодно забрать.";
    if (motifs.skewer || motifs.pin) return "Посмотри на линии и диагонали: мои фигуры стоят друг за другом.";
    if (motifs.discovered.length) return "Одна твоя фигура закрывает дорогу другой. Что будет, если её убрать?";
    if (motifs.rescues) return "Одна из твоих фигур под боем. Как ей помочь?";
    if (motifs.promotes || (move.piece === "p" && /[67]/.test(move.to[1]) && move.color === "w")) {
      return "Вспомни, чего больше всего хочет каждая пешка.";
    }
    if (line && lineSwing(fen, line.pv, move.color) >= 2) return "Здесь есть комбинация. Проверь шахи, взятия и угрозы.";
    if (motifs.castles) return "Подумай о безопасности короля.";
    if (motifs.develops) return "Не все твои фигуры в игре. Какую пора вывести?";
    if (motifs.attacks) return "Поищи ход с нападением, чтобы мне пришлось защищаться.";
    if (motifs.center) return "Обрати внимание на центр доски.";
    if (move.captured) return "Подумай о размене.";
    return "Найди свою самую пассивную фигуру и подумай, куда ей лучше встать.";
  };

  return [
    { text: idea() },
    { text: `Присмотрись к одной фигуре: это ${PIECE[move.piece].nom} на ${move.from}.`, square: move.from },
    {
      text: [`Лучший ход здесь: ${spokenMove(move)}.`, moveNotes(motifs)[0]].filter(Boolean).join(" "),
      arrow: { from: move.from, to: move.to, kind: "hint" },
    },
  ];
}
