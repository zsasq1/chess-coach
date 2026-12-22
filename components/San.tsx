import { figurine } from "@/lib/chess/pieces";

/** Ход со значком фигуры. Сам значок крупнее букв: в шрифте он мелкий. */
export function San({ san, outline }: { san: string; outline?: boolean }) {
  const text = figurine(san, outline);
  const icon = /^[♔-♞]/.exec(text)?.[0];
  return (
    <span>
      {icon && <span className="mr-px inline-block text-[1.45em] leading-none align-[-0.12em]">{`${icon}\uFE0E`}</span>}
      {icon ? text.slice(1) : text}
    </span>
  );
}
