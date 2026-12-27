import { CLAIM_AFTER_MS, FIRST_MOVE_MS, TIME_LIMITS } from "../../lib/friends/protocol";
import type { Hall } from "./hall";

/** Сроки и ограничения. На настоящем сервере действуют эти числа, тесты подставляют свои через переменные с теми же именами. */
const DEFAULTS = {
  FIRST_MOVE_MS,
  CLAIM_AFTER_MS,
  CHALLENGE_MS: 24 * 60 * 60_000,
  /** Вызов приняли без вызвавшего: столько партия начнётся сама, когда он вернётся. Потом согласие нужно подтвердить. */
  AGREED_MS: 15 * 60_000,
  CODE_MS: 10 * 60_000,
  /** Сайт проверяет связь каждые 8 секунд, а вкладка в фоне — раз в минуту: чаще браузер не даёт. Кто молчит дольше — ушёл. */
  SILENT_MS: 75_000,
  /** Открытый на экране сайт отзывается каждые 8 секунд. Дольше молчит свёрнутый: партию с ним начинать рано. А если он не свёрнут, у него нет связи. */
  HERE_MS: 25_000,
  /** Столько стоят часы того, кто пропал посреди своего хода. Победу обычно забирают раньше, а это предел для партии, которую бросили оба. */
  PAUSE_MS: 30 * 60_000,
  /** Время вышло, а на связи ли игрок, непонятно: через столько проверяем снова. */
  DOUBT_MS: 2000,
  /** Соединение, которое не представилось, закрывается. */
  HELLO_MS: 10_000,
  MIN_BASE: TIME_LIMITS.base.min,
  /** С одной сети: новых ников в сутки, попыток ввести код в час, соединений сразу. */
  REGISTER_LIMIT: 10,
  LOGIN_LIMIT: 10,
  SOCKET_LIMIT: 50,
};
export type Settings = { [name in keyof typeof DEFAULTS]: number };
export type Env = { HALL: DurableObjectNamespace<Hall>; ORIGINS: string[]; LOG?: string } & { [name in keyof Settings]?: string };

export function readSettings(env: Env): Settings {
  const settings: Settings = { ...DEFAULTS };
  for (const name of Object.keys(DEFAULTS) as (keyof Settings)[]) if (env[name]) settings[name] = Number(env[name]);
  return settings;
}
