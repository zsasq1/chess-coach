"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { CoachBubble } from "./CoachBubble";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/";
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/login", { json: { password } });
      // Только адреса внутри сайта: чужой адрес в параметре next игнорируем.
      const target = new URL(next, location.origin);
      location.replace(target.origin === location.origin ? target.pathname + target.search : "/");
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <h1 className="sr-only">Вход</h1>
      <CoachBubble mood={error ? "confused" : "hello"} name="Тренер">
        <p role={error ? "alert" : undefined}>{error ? `${error}.` : "Привет! Введи пароль, и продолжим занятия. На этом устройстве он понадобится один раз."}</p>
      </CoachBubble>
      <label className="flex flex-col gap-1.5 font-semibold">
        Пароль
        <input
          className="field font-normal"
          type="password"
          name="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      <button type="submit" className="btn btn-go min-h-12 text-lg" disabled={busy}>
        {busy ? "Проверяю…" : "Войти"}
      </button>
    </form>
  );
}
