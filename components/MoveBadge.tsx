import type { ReactNode } from "react";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";

type Look = { color: string; mark: ReactNode };

const STROKE = { fill: "none", stroke: "#fff", strokeWidth: 2.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const text = (mark: string) => (
  <text x="12" y="12.600" textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize="14.500" fontWeight="900" letterSpacing={mark.length > 1 ? -0.8 : 0}>
    {mark}
  </text>
);

const LOOK: Record<MoveClass, Look> = {
  brilliant: { color: "#22b8a0", mark: text("!!") },
  great: { color: "#6f94bd", mark: text("!") },
  tricky: { color: "#7b67e6", mark: text("!?") },
  best: { color: "#7db14c", mark: <path fill="#fff" d="m12 4.900 2.150 4.500 4.900.65-3.600 3.400.9 4.900L12 15.950l-4.350 2.400.9-4.900-3.600-3.400 4.900-.65z" /> },
  excellent: {
    color: "#7db14c",
    mark: <path fill="#fff" d="M6 11.200h2.300v6.600H6zM9.400 11.200l2.800-5.900c1.300 0 2 .9 1.800 2.100l-.4 2.500h3.200c1 0 1.700.9 1.500 1.900l-.9 4.400c-.2.900-.9 1.600-1.900 1.600H9.400z" />,
  },
  good: { color: "#8fac77", mark: <path {...STROKE} d="m7 12.700 3.300 3.300L17 8.800" /> },
  book: {
    color: "#cda077",
    mark: <path fill="#fff" d="M11.300 8.100C9.700 7 7.600 6.600 5.300 6.800v9.700c2.300-.2 4.400.2 6 1.300zM12.700 8.100c1.600-1.100 3.700-1.500 6-1.300v9.700c-2.300-.2-4.400.2-6 1.300z" />,
  },
  forced: { color: "#8b9c86", mark: <path {...STROKE} d="M6.500 12h10M12.700 7.700 17 12l-4.300 4.300" /> },
  inaccuracy: { color: "#e8b730", mark: text("?!") },
  mistake: { color: "#f59a4e", mark: text("?") },
  miss: { color: "#f27468", mark: <path {...STROKE} d="m8 8 8 8M16 8l-8 8" /> },
  blunder: { color: "#ea4030", mark: text("??") },
};

/** От лучшего к худшему: порядок строк в отчёте. */
export const CLASS_ORDER = Object.keys(LOOK) as MoveClass[];

export const classColor = (cls: MoveClass): string => LOOK[cls].color;

export function MoveBadge({ cls, size = 20 }: { cls: MoveClass; size?: number | string }) {
  const { color, mark } = LOOK[cls];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={CLASS_LABEL[cls]} className="shrink-0">
      <title>{CLASS_LABEL[cls]}</title>
      <circle cx="12" cy="12.500" r="11.500" fill="rgb(0 0 0 / .28)" />
      <circle cx="12" cy="11.700" r="11.500" fill={color} />
      {mark}
    </svg>
  );
}
