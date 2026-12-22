import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";

const LOOK: Record<MoveClass, { color: string; mark: string }> = {
  brilliant: { color: "#1c9e95", mark: "!!" },
  great: { color: "#4b7fbd", mark: "!" },
  best: { color: "#5d9440", mark: "★" },
  excellent: { color: "#5d9440", mark: "✓" },
  good: { color: "#73896f", mark: "✓" },
  book: { color: "#96744b", mark: "≡" },
  forced: { color: "#73896f", mark: "→" },
  inaccuracy: { color: "#d9a520", mark: "?!" },
  mistake: { color: "#dc7a28", mark: "?" },
  miss: { color: "#d4574a", mark: "×" },
  blunder: { color: "#c0322a", mark: "??" },
};

export const classColor = (cls: MoveClass): string => LOOK[cls].color;

export function MoveBadge({ cls, size = 20 }: { cls: MoveClass; size?: number | string }) {
  const { color, mark } = LOOK[cls];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={CLASS_LABEL[cls]} className="shrink-0">
      <title>{CLASS_LABEL[cls]}</title>
      <circle cx="12" cy="12" r="11.500" fill={color} stroke="rgb(0 0 0 / .25)" />
      <text
        x="12"
        y="12.700"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#fff"
        fontSize={mark.length > 1 ? 13 : 15}
        fontWeight="800"
        letterSpacing={mark.length > 1 ? -0.5 : 0}
      >
        {mark}
      </text>
    </svg>
  );
}
