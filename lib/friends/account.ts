import { create } from "zustand";

/** Ключ, по которому сервер узнаёт это устройство. Лежит отдельно от соединения: спросить о нике нужно на каждой странице. */
const TOKEN = "friends-token";

export function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN);
  } catch {
    return null;
  }
}
export function writeToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN, token);
    else localStorage.removeItem(TOKEN);
  } catch {}
}
/** Выбран ли на этом устройстве ник. */
export const hasAccount = (): boolean => readToken() !== null;

/** Всё, что нужно знать о друзьях остальному сайту. on — пора подключаться, waiting — сколько друзей ждут ответа: число стоит в меню. */
export const useFriendsMark = create<{ on: boolean; waiting: number }>(() => ({ on: false, waiting: 0 }));
