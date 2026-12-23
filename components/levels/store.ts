import { create } from "zustand";
import { api } from "@/lib/client";
import { restore, type Progress } from "@/lib/game/levels";

type LevelsState = {
  /** null — ещё не загружен. */
  progress: Progress | null;
  problem: string | null;
  saveProblem: string | null;
  load(): Promise<void>;
  change(step: (progress: Progress) => Progress): void;
};

/** Записи идут строго по очереди: прогресс хранится целиком, и старый не должен лечь поверх нового. */
let saving: Promise<void> = Promise.resolve();

export const useLevels = create<LevelsState>((set, get) => ({
  progress: null,
  problem: null,
  saveProblem: null,
  async load() {
    await saving;
    const { progress, saveProblem } = get();
    // Несохранённое важнее того, что лежит в базе.
    if (saveProblem) return;
    try {
      const saved = await api<Partial<Progress> | null>("/api/levels");
      // Пока шёл запрос, задачу могли решить: тогда ответ уже устарел.
      if (get().progress === progress) set({ progress: restore(saved), problem: null });
    } catch (error) {
      set({ problem: (error as Error).message });
    }
  },
  change(step) {
    const { progress } = get();
    if (!progress) return;
    const next = step(progress);
    set({ progress: next });
    saving = saving.then(() =>
      api("/api/levels", { method: "PUT", json: next }).then(
        () => set({ saveProblem: null }),
        (error: Error) => set({ saveProblem: `Прогресс не сохранился. ${error.message}` }),
      ),
    );
  },
}));
