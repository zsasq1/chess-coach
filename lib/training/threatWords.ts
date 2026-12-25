import { Chess, type Move } from "chess.js";
import { lineToMoves, moveFromUci, spokenMove, tryMove } from "../chess/notation";
import { other, PIECE, VALUE } from "../chess/pieces";
import { moveMotifs } from "../chess/tactics";
import { listPieces, punish, type Punishment } from "../coach/facts";
import type { EngineLine } from "../engine/uci";

/*
 * Слова тренажёра «Что задумал соперник?». passed — позиция, как если бы ученик пропустил ход: ходит тренер.
 * line — вариант из data/threats: «540 c5f2 g1h1», «#2 e8e1 g1h2».
 */

export function parseLine(line: string): EngineLine {
  const [score, ...pv] = line.split(" ");
  const mate = score.startsWith("#");
  return { depth: 0, cp: mate ? null : Number(score), mate: mate ? Number(score.slice(1)) : null, pv };
}

const cap = (text: string): string => text[0].toUpperCase() + text.slice(1);
/** Чем можно забрать фигуру на этом поле, не нарушая правил: связанная фигура её не защищает. */
const captures = (fen: string, square: string): Move[] => new Chess(fen).moves({ verbose: true }).filter((move) => move.captured && move.to === square);

const loud = (move: Move): string => `${spokenMove(move)}${/[+#]/.test(move.san) ? " с шахом" : ""}`;

export type ThreatKind = "mate" | "take" | "fork" | "skewer" | "discovered" | "pin";

/**
 * В чём угроза. Двойной удар считается, только если в варианте движка тренер потом забирает как раз ту фигуру, о которой мы скажем.
 * null — коротко такую угрозу не объяснить.
 */
export function threatKind(passed: string, line: string): ThreatKind | null {
  const { mate, pv } = parseLine(line);
  if (mate) return mate <= 2 ? "mate" : null;
  const { move, fork, captureGain, skewer, discovered, pin } = moveMotifs(passed, pv[0])!;
  const [, reply, next] = lineToMoves(passed, pv, 3);
  const taken = next?.captured && reply.to !== move.to ? next.to : null;
  if (fork.some(({ square, type }) => type !== "k" && square === taken)) return "fork";
  if (captureGain >= 2) return "take";
  if (skewer && skewer.behind.square === taken) return "skewer";
  if (discovered.length && discovered.every(({ type }) => type !== "k") && discovered.some(({ square }) => square === next?.to)) return "discovered";
  if (pin && pin.front.square === taken) return "pin";
  return null;
}

/** Что тренер сделал бы, если бы ученик пропустил ход. */
export function explainThreat(passed: string, line: string): string {
  const { mate, pv } = parseLine(line);
  const { move, fork, skewer, discovered, pin } = moveMotifs(passed, pv[0])!;
  const mover = PIECE[move.piece];
  const spoken = mate === 1 ? spokenMove(move) : loud(move);
  switch (threatKind(passed, line)) {
    case "mate": {
      if (mate === 2) return `Я собирался поставить мат в 2 хода: ${spoken}, а следующим ходом мат.`;
      const board = new Chess(move.after);
      const beside = board.attackers(move.to, other(move.color)).some((square) => board.get(square)!.type === "k");
      const guard = beside && board.attackers(move.to, move.color)[0];
      return `Я собирался поставить мат: ${spoken}${guard ? `, а ${PIECE[board.get(guard)!.type].nom} ${guard} ${mover.fem ? "её" : "его"} защищает` : ""}.`;
    }
    case "fork":
      return `Я собирался сделать вилку: ${mover.nom} на ${move.to} нападает сразу на ${listPieces(fork)}.`;
    case "take": {
      const victim = PIECE[move.captured!];
      const plan = `Я собирался взять ${victim.acc} на ${move.to}`;
      const board = new Chess(passed);
      const [attackers, defenders] = [move.color, other(move.color)].map((color) => board.attackers(move.to, color).length);
      if (!defenders) return `${plan}: ${victim.fem ? "её" : "его"} никто не защищает.`;
      if (!captures(move.after, move.to).length) return `${plan}: забрать в ответ ты не сможешь.`;
      if (VALUE[move.captured!] > VALUE[move.piece]) return `${plan} ${mover.ins}. Даже если ты заберёшь ${mover.acc}, ${victim.nom} дороже.`;
      if (attackers > defenders) return `${plan}: нападаю я на ${victim.fem ? "неё" : "него"} чаще, чем ты защищаешь.`;
      return `${plan}: после всех разменов у меня останется лишняя фигура.`;
    }
    case "skewer":
      return `Я собирался ударить насквозь: ${PIECE[skewer!.front.type].nom} ${skewer!.front.square} уйдёт, и я заберу ${PIECE[skewer!.behind.type].acc} ${skewer!.behind.square}.`;
    case "discovered":
      return `Я собирался открыть линию: ${spoken}, и под боем ${listPieces(discovered, "nom")}.`;
    default: {
      const { front, behind } = pin!;
      return `Я собирался связать ${PIECE[front.type].acc} ${front.square}: за ${PIECE[front.type].fem ? "ней" : "ним"} стоит ${PIECE[behind.type].nom} ${behind.square}.`;
    }
  }
}

/** Ученик сходил за тренера, но угрозу не нашёл. weaker — ход тоже хороший, только не самый сильный. */
export function explainMiss(passed: string, uci: string, weaker: boolean): string {
  if (weaker) return "Так мне тоже было бы хорошо, но у меня есть ход ещё сильнее. Поищи его.";
  const { move, captureGain, sacrifice, check } = moveMotifs(passed, uci)!;
  const mover = PIECE[move.piece];
  if (move.captured) {
    if (captureGain < 0) return `Мне это невыгодно: за ${PIECE[move.captured].acc} я отдам ${mover.acc}. Ищи другой ход.`;
    if (captureGain === 0) return "Это просто размен, я ничего не выиграю. Ищи угрозу посильнее.";
    if (captureGain === 1) return "Так я выиграю только пешку. Я задумал кое-что посерьёзнее.";
    return "Взять можно, но у тебя найдётся сильный ответ. Ищи другой ход.";
  }
  if (sacrifice) return `Там ты заберёшь ${mover.fem ? "мою" : "моего"} ${mover.acc}. Ищи ход, который мне выгоден.`;
  if (check) return "Это шах, но от него легко спастись. Ищи удар посильнее.";
  return "Так я сразу ничего не выиграю. Проверь все мои шахи и взятия.";
}

/** Чем хорош верный ответ. next — что ученик сделает, если тренер всё-таки осуществит угрозу. */
export function explainAnswer(fen: string, uci: string, passed: string, line: string, next = ""): string {
  const { mate, pv } = parseLine(line);
  const threat = moveFromUci(passed, pv[0])!;
  const kind = threatKind(passed, line);
  const { move, mate: mates, check, rescues } = moveMotifs(fen, uci)!;
  const attacker = PIECE[threat.piece];
  if (mates) return "Это мат!";
  if (move.to === threat.from) return `Ты забираешь ${attacker.acc} ${threat.from}: именно ${attacker.fem ? "она тебе и грозила" : "он тебе и грозил"}.`;
  if (kind !== "mate" && threat.captured && move.from === threat.to) {
    const leaves = `${cap(PIECE[move.piece].nom)} уходит`;
    const how = check ? " с шахом" : "";
    return rescues?.square === move.from ? `${leaves} из-под боя${how}.` : `${leaves}${how}, и брать на ${threat.to} мне больше нечего.`;
  }
  if (check) return "Это шах, и мне придётся отвечать на него.";
  const chess = new Chess(move.after);
  const replay = tryMove(chess, pv[0]);
  if (!replay) return `Теперь ${attacker.nom} на ${threat.to} не попадёт.`;
  // Забрать фигуру на этом поле раньше было нельзя, а теперь можно.
  const guarded = captures(replay.after, threat.to).length > 0 && !captures(threat.after, threat.to).length;
  if (mate === 1) {
    if (guarded) return `Мата больше нет: ${attacker.acc} на ${threat.to} теперь можно забрать.`;
    return chess.moves({ verbose: true }).some(({ piece }) => piece === "k") ? "Мата больше нет: королю есть куда уйти." : "Мата больше нет: от шаха можно закрыться.";
  }
  const again = moveMotifs(move.after, pv[0])!;
  if (kind === "take" && again.captureGain <= 0) {
    const victim = PIECE[threat.captured!];
    return guarded ? `Теперь ${victim.nom} ${threat.to} под защитой.` : `Теперь брать ${victim.acc} на ${threat.to} мне невыгодно.`;
  }
  if (!threat.captured && guarded && again.sacrifice > 0) return `Теперь ${attacker.acc} на ${threat.to} можно забрать.`;
  const reply = moveFromUci(replay.after, next);
  if (!reply) return "Моя угроза тебе больше не страшна.";
  return `${mate ? "Мата больше нет. " : ""}Если теперь ${loud(replay)}, твой ответ: ${loud(reply)}.`;
}

/** Ответ тренера на неверный ход: что он сделает на доске, почему это плохо и стрелки. */
export function answerMistake(fen: string, uci: string, line: string): Punishment {
  const nothing = { fen, best: null, lines: [] };
  return punish(fen, uci, nothing, { ...nothing, lines: [parseLine(line)] }, { secret: true, defence: true })!;
}
