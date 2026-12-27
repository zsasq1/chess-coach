"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./client";

/** Загрузка данных страницы с состоянием ошибки и повтором. get — если прочитать нужно по-своему. */
export function useData<T>(path: string, get: (path: string, init: RequestInit) => Promise<T> = api): { data: T | null; error: string | null; reload: () => void; setData: (value: T) => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    get(path, { signal: abort.signal })
      .then((data) => setState({ data, error: null }))
      .catch((error: Error) => {
        if (!abort.signal.aborted) setState({ data: null, error: error.message });
      });
    return () => abort.abort();
  }, [path, attempt, get]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: null }), []);
  return { ...state, reload, setData };
}
