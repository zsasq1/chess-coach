"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import type { AiStatus } from "@/lib/coach/ai";
import { useSettings } from "@/lib/game/settings";
import type { Settings } from "@/lib/game/types";
import { asset, STATIC } from "@/lib/site";
import { useData } from "@/lib/useData";
import { speak } from "@/lib/voice";
import { LookPicker } from "./LookPicker";
import { PageBody, Problem } from "./Page";
import { VoicePicker } from "./VoicePicker";

type Toggle = { key: keyof Settings & ("voice" | "evalBar" | "arrows" | "badges"); label: string; hint: string };
const TOGGLES: Toggle[] = [
  { key: "voice", label: "Голос тренера", hint: "Тренер произносит свои реплики вслух" },
  { key: "evalBar", label: "Шкала оценки", hint: "Полоска показывает, у кого сейчас лучше" },
  { key: "arrows", label: "Стрелки", hint: "Тренер рисует угрозы и идеи на доске" },
  { key: "badges", label: "Значки ходов", hint: "Лучший, хороший, неточность, ошибка, зевок" },
];

export function SettingsScreen() {
  const settings = useSettings();
  const ai = useData<AiStatus>("/api/coach/status");
  const spent = ai.data && `Сегодня потрачено примерно $${ai.data.spent.toFixed(2)} из $${ai.data.budget.toFixed(2)}.`;
  return (
    <PageBody title="Настройки">
      <div className="flex max-w-xl flex-col gap-7">
        {settings.error && <Problem text={settings.error} />}
        <label className="block font-semibold">
          Имя тренера
          <input
            key={String(settings.loaded)}
            className="field mt-1.5 font-normal"
            defaultValue={settings.coachName}
            disabled={!settings.loaded}
            maxLength={24}
            onBlur={(event) => {
              const coachName = event.target.value.trim();
              if (!coachName) event.target.value = settings.coachName;
              else if (coachName !== settings.coachName) void settings.change({ coachName });
            }}
          />
        </label>
        <VoicePicker />
        <div className="flex flex-col divide-y divide-line">
          {TOGGLES.map(({ key, label, hint }) => (
            <label key={key} className="flex cursor-pointer items-center justify-between gap-4 py-3">
              <span>
                <span className="block font-semibold">{label}</span>
                <span className="block text-muted">{hint}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="peer sr-only"
                checked={settings[key]}
                disabled={!settings.loaded}
                onChange={(event) => {
                  void settings.change({ [key]: event.target.checked });
                  if (key === "voice" && event.target.checked) speak("Теперь я говорю вслух.");
                }}
              />
              <span
                aria-hidden="true"
                className="relative h-7 w-12 shrink-0 rounded-full bg-raised transition-colors peer-checked:bg-go peer-focus-visible:outline-3 peer-focus-visible:outline-brass after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-paper after:transition-transform peer-checked:after:translate-x-5"
              />
            </label>
          ))}
        </div>
        <LookPicker />
        <section>
          <h2 className="mb-1 text-xl font-bold">Живой тренер</h2>
          {ai.error && <p className="text-muted">Не удалось узнать состояние. {ai.error}</p>}
          {ai.data?.status === "ready" && <p className="text-muted">DeepSeek подключён. {spent}</p>}
          {ai.data?.status === "budget" && (
            <p className="text-muted">Дневной лимит исчерпан, до завтра тренер говорит готовыми фразами. {spent}</p>
          )}
          {STATIC && ai.data && <KeyForm status={ai.data} onChange={ai.setData} />}
          {!STATIC && ai.data?.status === "no_key" && (
            <p className="text-muted">
              Ключ DeepSeek не задан, поэтому тренер говорит готовыми фразами и не отвечает в чате. Добавь DEEPSEEK_API_KEY в файл .env.local или в настройки Vercel.
            </p>
          )}
        </section>
        {settings.canLogout && (
          <button
            type="button"
            className="btn self-start"
            onClick={async () => {
              await api("/api/logout", { method: "POST" }).catch(() => undefined);
              location.reload();
            }}
          >
            Выйти на этом устройстве
          </button>
        )}
        <p className="text-sm text-muted">
          Ходы считает <a className="underline" href="https://github.com/nmrugg/stockfish.js">Stockfish</a>{" "}
          (<a className="underline" href={asset("/engine/COPYING.txt")}>лицензия GPL-3.0</a>). Задачи и названия дебютов взяты из открытой базы{" "}
          <a className="underline" href="https://database.lichess.org">Lichess</a>.{" "}
          Живой голос: <a className="underline" href="https://huggingface.co/Supertone/supertonic-3">Supertonic 3</a> (лицензия OpenRAIL-M), ударения:{" "}
          <a className="underline" href="https://github.com/Den4ikAI/ruaccent">RUAccent</a>.
        </p>
      </div>
    </PageBody>
  );
}

/** На сайте без сервера ключ хранится в этом браузере. */
function KeyForm({ status, onChange }: { status: AiStatus; onChange: (status: AiStatus) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: "PUT" | "DELETE", key?: string) {
    setBusy(true);
    setError(null);
    try {
      onChange(await api<AiStatus>("/api/key", { method, json: { key } }));
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy(false);
  }

  if (status.status !== "no_key") {
    return <button type="button" className="btn mt-3" disabled={busy} onClick={() => void send("DELETE")}>Убрать ключ</button>;
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void send("PUT", String(new FormData(event.currentTarget).get("key")));
      }}
    >
      <p className="text-muted">
        Сейчас тренер говорит готовыми фразами. С ключом DeepSeek он объясняет живым языком и отвечает в чате. Ключ создаётся на{" "}
        <a className="text-ink underline" href="https://platform.deepseek.com" target="_blank" rel="noreferrer">platform.deepseek.com</a>.
      </p>
      <label className="font-semibold">
        Ключ DeepSeek
        <input className="field mt-1.5 font-normal" name="key" type="password" autoComplete="off" placeholder="sk-…" required minLength={10} />
      </label>
      <p className="text-sm text-muted">Ключ останется в этом браузере. На чужом устройстве его лучше не вводить.</p>
      {error && <p role="alert" className="text-alarm">{error}.</p>}
      <button type="submit" className="btn btn-go self-start" disabled={busy}>{busy ? "Проверяю…" : "Подключить"}</button>
    </form>
  );
}
