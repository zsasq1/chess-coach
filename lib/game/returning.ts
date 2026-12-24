import { DEFAULT_SETTINGS, type Settings } from "./types";

const KEY = "coach-returning";
const RENAMED = "coach-renamed";
const YES = "1";
const NO = "0";
const ATTR = "data-returning";

/** Возвращающийся мог сохранить партию или настройки: до ответа о партии форму ему не показываем. */
export function isReturning(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === YES) return true;
    // Явное «ничего не сохранено» сильнее старого признака первого визита.
    if (saved === NO) return false;
    return localStorage.getItem(RENAMED) !== null;
  } catch {
    // В приватном режиме хранилища нет: ведём себя как раньше, с облачком.
    return true;
  }
}

/** Партия или настройки сохранены: при следующем заходе сразу прячем форму до чтения партии. */
export function markReturning(): void {
  try {
    localStorage.setItem(KEY, YES);
  } catch {}
  document.documentElement.setAttribute(ATTR, "");
}

/** После загрузки: запомнить, есть ли что восстанавливать, чтобы новичок в следующий раз сразу увидел форму. */
export function settleReturning(returning: boolean): void {
  if (returning) return markReturning();
  try {
    localStorage.setItem(KEY, NO);
    document.documentElement.removeAttribute(ATTR);
  } catch {}
}

/** То же правило для перехода по меню: встроенный скрипт в <head> при этом не перезапускается. */
export function syncReturning(): void {
  if (isReturning()) document.documentElement.setAttribute(ATTR, "");
  else document.documentElement.removeAttribute(ATTR);
}

/** Настройки отличаются от стандартных: форму с чужим уровнем нельзя показывать до их загрузки. */
export function settingsChanged(settings: Settings): boolean {
  return (Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).some((key) => settings[key] !== DEFAULT_SETTINGS[key]);
}

/** То же правило до первого кадра: атрибут на <html> заранее прячет форму у возвращающихся. */
export const returningScript = (): string =>
  `try{var s=localStorage.getItem("${KEY}");if(s==="${YES}"||(s!=="${NO}"&&localStorage.getItem("${RENAMED}")!==null))document.documentElement.setAttribute("${ATTR}","")}catch(e){document.documentElement.setAttribute("${ATTR}","")}`;
