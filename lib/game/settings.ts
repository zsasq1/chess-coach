import { create } from "zustand";
import { api } from "../client";
import { stopSpeaking } from "../voice";
import { markReturning } from "./returning";
import { DEFAULT_SETTINGS, type Settings } from "./types";
import { STATIC } from "../site";

type SettingsState = Settings & {
  loaded: boolean;
  canLogout: boolean;
  error: string | null;
  load(): Promise<void>;
  change(patch: Partial<Settings>): Promise<void>;
};

/** Прежнее имя тренера по умолчанию. Заменяем его один раз: потом так можно назвать тренера самому. */
const OLD_NAME = "Семёныч";
const RENAMED = "coach-renamed";

let loading: Promise<void> | null = null;

export const useSettings = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  canLogout: false,
  error: null,
  load: () =>
    (loading ??= (async () => {
      try {
        set({ ...(await api<Settings & { canLogout: boolean }>("/api/settings")), loaded: true, error: null });
        if (typeof localStorage === "undefined" || localStorage.getItem(RENAMED)) return;
        localStorage.setItem(RENAMED, "1");
        if (get().coachName === OLD_NAME) void get().change({ coachName: DEFAULT_SETTINGS.coachName });
      } catch (error) {
        set({ loaded: true, error: (error as Error).message });
      }
    })()),
  async change(patch) {
    // Сохраняем все настройки сразу, поэтому сначала нужны прежние: иначе их затрут стандартные.
    if (!get().loaded) await get().load();
    set(patch);
    if (patch.voice === false) stopSpeaking();
    const state = get();
    const json = Object.fromEntries((Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]).map((key) => [key, state[key]]));
    try {
      await api("/api/settings", { method: "PUT", json });
      set({ error: null });
      if (STATIC) markReturning();
    } catch (error) {
      set({ error: `Настройки не сохранились. ${(error as Error).message}` });
    }
  },
}));
