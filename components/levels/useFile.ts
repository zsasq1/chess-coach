"use client";

import { useEffect, useState } from "react";

/** Файл с задачами: он загружается отдельно от страницы. load должна быть одной и той же функцией. */
export function useFile<A, T>(load: (arg: A) => Promise<T>, arg: A): { data: T | null; failed: boolean } {
  const [state, setState] = useState<{ arg: A; data: T | null; failed: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    load(arg).then(
      (data) => active && setState({ arg, data, failed: false }),
      () => active && setState({ arg, data: null, failed: true }),
    );
    return () => {
      active = false;
    };
  }, [load, arg]);
  return state && state.arg === arg ? state : { data: null, failed: false };
}
