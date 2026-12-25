import type { Color } from "chess.js";
import { MiniBoard } from "./MiniBoard";

export type CardInfo = { name: string; short: string; fen: string; side: Color; note: string | null };

/** Строка списка уроков: ссылка или кнопка с маленькой доской. */
export const CARD = "-mx-2 flex items-center gap-4 rounded-lg p-2 hover:bg-raised";

export function CardBody({ name, short, fen, side, note }: CardInfo) {
  return (
    <>
      <MiniBoard fen={fen} orientation={side} className="w-20 shrink-0" />
      <span className="min-w-0">
        <span className="block text-lg font-bold">{name}</span>
        <span className="block text-muted">{short}</span>
        <span className="block text-sm text-go">{note ?? " "}</span>
      </span>
    </>
  );
}
