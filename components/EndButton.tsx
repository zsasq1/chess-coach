/** Сюда возвращается фокус, когда окно итога закрыли. */
export const END_BUTTON = "end-button";

/** Открывает итог законченной партии ещё раз. Лежит поверх портрета или строки состояния: своего места под доской для неё нет. */
export function EndButton({ onClick, className }: { onClick: () => void; className: string }) {
  return <button type="button" id={END_BUTTON} aria-label="Итог партии" title="Итог партии" aria-haspopup="dialog" className={`absolute z-1 ${className}`} onClick={onClick} />;
}
