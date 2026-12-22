import { create } from "zustand";
import { api } from "../client";
import { stopSpeaking } from "../voice";
import { DEFAULT_SETTINGS, type Settings } from "./types";

type SettingsState = Settings & {
  loaded: boolean;
  canLogout: boolean;
  error: string | null;
  load(): Promise<void>;
  change(patch: Partial<Settings>): Promise<void>;
};

export const useSettings = create<SettingsState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  canLogout: false,
  error: null,
  async load() {
    if (get().loaded) return;
    try {
      set({ ...(await api<Settings & { canLogout: boolean }>("/api/settings")), loaded: true, error: null });
    } catch (error) {
      set({ loaded: true, error: (error as Error).message });
    }
  },
  async change(patch) {
    set(patch);
    if (patch.voice === false) stopSpeaking();
    const { coachName, voice, evalBar, arrows, badges, level } = get();
    try {
      await api("/api/settings", { method: "PUT", json: { coachName, voice, evalBar, arrows, badges, level } });
      set({ error: null });
    } catch (error) {
      set({ error: `Настройки не сохранились. ${(error as Error).message}` });
    }
  },
}));
