const FILES: Record<string, string> = { a: "а", b: "бэ", c: "цэ", d: "дэ", e: "е", f: "эф", g: "жэ", h: "аш" };

const UNITS = "ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать".split(" ");
const TENS = "двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто".split(" ");
const HUNDREDS = "сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот".split(" ");
const THOUSANDS = ["", "тысяча", "две тысячи", "три тысячи", "четыре тысячи"];

/** 1240 → «тысяча двести сорок». Больше 9999 тренеру не нужно. */
export function numberWords(n: number): string {
  if (n < 20) return UNITS[n];
  const parts: string[] = [];
  const thousands = Math.floor(n / 1000);
  if (thousands) parts.push(THOUSANDS[thousands] ?? `${UNITS[thousands]} тысяч`);
  if (n % 1000 >= 100) parts.push(HUNDREDS[Math.floor((n % 1000) / 100) - 1]);
  const rest = n % 100;
  if (rest >= 20) parts.push(TENS[Math.floor(rest / 10) - 2]);
  if (rest >= 20 ? rest % 10 : rest) parts.push(UNITS[rest >= 20 ? rest % 10 : rest]);
  return parts.join(" ");
}

/** Слова женского рода, которые тренер считает: «две фигуры», а не «два фигуры». */
const SHE = /(\d+)(?=\s+(?:фигур|пеш|лад|задач|ошиб|парти|минут|секунд))/g;

/** «конь f3» → «конь эф три»: иначе голос читает поля и числа по-английски. */
export function speakable(text: string): string {
  return text
    .replace(/\b([a-h])([1-8])\b/g, (_, file: string, rank: string) => `${FILES[file]} ${UNITS[Number(rank)]}`)
    .replace(SHE, (digits) => (digits.length > 4 ? digits : numberWords(Number(digits)).replace(/один$/, "одна").replace(/два$/, "две")))
    .replace(/\d+/g, (digits) => (digits.length > 4 ? digits : numberWords(Number(digits))));
}

/** Делит речь на предложения: первое звучит, пока готовятся остальные. Совсем короткие склеиваем. */
export function sentences(text: string): string[] {
  const list: string[] = [];
  for (const part of text.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean)) {
    const last = list.at(-1);
    if (last && last.length < 25 && last.length + part.length < 60) list[list.length - 1] = `${last} ${part}`;
    else list.push(part);
  }
  return list;
}
