/**
 * Ударения для живого голоса. Модель речи сама иногда ошибается («дОговор»), но слушается знака над гласной.
 * Словари и маленькая модель для незнакомых слов — из проекта RUAccent (MIT).
 */
const VOWELS = /[аеёиоуыэюя]/g;
const ACCENT = "\u0301";

export type Dictionaries = {
  /** "абак" → "аб+ак" */
  accents: Record<string, string>;
  /** "еще" → "ещё" */
  yo: Record<string, string>;
  /** Слова, где ударение зависит от смысла. */
  homographs: Record<string, unknown>;
};

/** Шахматные слова и имена, а также слова с двумя вариантами, из которых тренеру нужен один. Большая буква — ударная. */
const OURS = new Map(
  `фЕрзевый фЕрзевого фЕрзевому фЕрзевом фЕрзевым фЕрзевых фЕрзевая фЕрзевой фЕрзевую
  вЕресова тАрраша цукертОрта уЭйра Энглунда карО
  былА бЫстро выводИ вывОдим вывОдят выхОдит выхОдят готОв грОба длИнно дорОга доскА доскИ какОй кОротко мАло мОгут
  нападАем нападАет нападАешь нападАй нападАют начАло одИн одноврЕменно пОле полЕй пОлю порА пОсле потОм примЕр равнО
  рАза рАзвиты сАмую свЯзи слУчай стоИт стоЯт удалОсь ужЕ урОк избегАй`
    .split(/\s+/)
    .map((word) => [word.toLowerCase(), word.search(/[А-ЯЁ]/)]),
);

/** «Стоит посмотреть», а не «конь стоит»: ударение зависит от следующего слова. Готовый знак голос слышит как есть. */
const WORTH = /(?<![а-яё])(сто)(ит\s+[а-яё]+(?:ть|ти|чь)(?:ся|сь)?)(?![а-яё])/gi;

/** Ставит знак ударения во всех словах, где оно известно. guess — модель для слов не из словаря. */
export async function withStress(text: string, dictionaries: Dictionaries, guess: (word: string) => Promise<number>): Promise<string> {
  const { accents, yo, homographs } = dictionaries;
  const has = (list: object, word: string) => Object.hasOwn(list, word);

  async function mark(original: string): Promise<string> {
    const plain = original.toLowerCase();
    if (has(yo, plain)) {
      const at = yo[plain].indexOf("ё");
      return original.slice(0, at) + (original[at] === "Е" ? "Ё" : "ё") + original.slice(at + 1);
    }
    if (plain.includes("ё") || (plain.match(VOWELS)?.length ?? 0) < 2) return original;
    let at = OURS.get(plain) ?? -1;
    if (at < 0) {
      // Пусть решает голос: он видит всё предложение.
      if (has(homographs, plain)) return original;
      at = has(accents, plain) ? accents[plain].indexOf("+") : await guess(plain);
    }
    return at < 0 ? original : original.slice(0, at + 1) + ACCENT + original.slice(at + 1);
  }

  const ready = text.replace(WORTH, `$1${ACCENT}$2`);
  const words = [...new Set(ready.match(/[а-яё]+/gi) ?? [])];
  const marked = new Map(await Promise.all(words.map(async (word) => [word, await mark(word)] as const)));
  return ready.replace(/[а-яё]+/gi, (word) => marked.get(word)!);
}
