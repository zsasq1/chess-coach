"use client";

import { useRef, useState } from "react";
import { api } from "../client";
import { useData } from "../useData";

/**
 * Прогресс тренажёра. progress — null, пока он не загрузился.
 * Если загрузить не вышло, тренироваться можно, но ничего не сохраняется: иначе прежний прогресс сотрётся. Об этом говорит problem.
 */
export function useProgress<T extends object>(id: string, empty: T) {
  const { data, error } = useData<Partial<T>>(`/api/training/${id}`);
  const [changed, setChanged] = useState<T | null>(null);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const latest = useRef<T | null>(null);
  const progress: T | null = changed ?? (data || error ? { ...empty, ...data } : null);

  async function save(change: (now: T) => T): Promise<void> {
    if (!progress) return;
    const next = (latest.current = change(latest.current ?? progress));
    setChanged(next);
    if (error) return;
    try {
      await api(`/api/training/${id}`, { method: "PUT", json: next });
      setUnsaved(null);
    } catch (failure) {
      setUnsaved(`Прогресс не сохранился. ${(failure as Error).message}`);
    }
  }

  return { progress, save, problem: error ? `Прогресс не загрузился. ${error}` : unsaved };
}
