import { useEffect, useState, type ComponentProps, type CSSProperties } from "react";
import { pieceImage } from "../PieceImage";

/** Пешка возникает, пробегает карточку и уходит. Само движение описано в globals.css. */
const COMES_MS = 880;
/** Несколько вызовов сразу: пешки бегут друг за другом. */
const STEP_MS = 80;
/** Карточка могла появиться прямо под пальцем: первые мгновения она не нажимается. */
export const DEAF_MS = 300;

/** Тень плашки поверх страницы. */
export const SHADE = "shadow-[0_0.75rem_2rem_rgb(0_0_0/0.5)]";

/** Вызов от друга, на странице и поверх неё: карточку приводит пешка, а потом рамка пульсирует, пока вызов ждёт. */
export function CallCard({ live, order = 0, over = false, className, children, ...frame }: ComponentProps<"div"> & {
  /** Вызвавший в сети: карточка пульсирует. */
  live: boolean;
  /** Какой по счёту вызов на странице. */
  order?: number;
  /** Висит над страницей: рамка отбрасывает тень. */
  over?: boolean;
}) {
  // Соседний вызов ушёл — номер другой, но своё движение карточка не начинает заново.
  const [wait] = useState(order * STEP_MS);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setReady(true), calm ? DEAF_MS : wait + COMES_MS * 0.88 + DEAF_MS);
    return () => clearTimeout(timer);
  }, [wait]);

  return (
    <div {...frame} data-call="" data-live={live ? "" : undefined} data-ready={ready ? "" : undefined} style={{ "--comes": `${COMES_MS}ms`, "--wait": `${wait}ms` } as CSSProperties}>
      <div className={`call-card ${className}`}>{children}</div>
      <span aria-hidden="true" className={`call-frame ${over ? SHADE : ""}`} />
      <span className="call-way">
        <span aria-hidden="true" data-testid="call-pawn" className="call-pawn" style={{ backgroundImage: pieceImage("wP") }} />
      </span>
    </div>
  );
}
