import type { Person } from "@/lib/friends/protocol";

const KEY = "friends-game";

/** Запоминает, с кем идёт партия: после перезагрузки раздел вернётся к ней сразу, а не мигнёт списком друзей. */
export function keepRival(rival: Person | null): void {
  try {
    if (rival) localStorage.setItem(KEY, JSON.stringify(rival));
    else localStorage.removeItem(KEY);
  } catch {}
}
export function keptRival(): Person | null {
  try {
    return JSON.parse(localStorage.getItem(KEY)!) as Person | null;
  } catch {
    return null;
  }
}
