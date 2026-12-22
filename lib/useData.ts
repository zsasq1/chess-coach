"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./client";

/** Загрузка данных страницы с состоянием ошибки и повтором. */
export function useData<T>(path: string): { data: T | null; error: string | null; reload: () => void; setData: (value: T) => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    api<T>(path, { signal: abort.signal })
      .then((data) => setState({ data, error: null }))
      .catch((error: Error) => {
        if (!abort.signal.aborted) setState({ data: null, error: error.message });
      });
    return () => abort.abort();
  }, [path, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: null }), []);
  return { ...state, reload, setData };
}
