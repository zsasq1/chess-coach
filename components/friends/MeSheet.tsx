import { useEffect, useState } from "react";
import { plural } from "@/lib/chess/pieces";
import { linkCode } from "@/lib/friends/connection";
import { rename } from "@/lib/friends/lobby";
import { nameProblem, type Me } from "@/lib/friends/protocol";
import { Sheet } from "../Sheet";
import { Ask } from "./NickForm";
import { PersonFace } from "./PersonFace";

/** Свой ник: сменить и открыть на другом устройстве. */
export function MeSheet({ me, open, onClose, opener }: { me: Me; open: boolean; onClose: () => void; opener: string }) {
  return (
    <Sheet open={open} onClose={onClose} title="Твой ник" id="me" opener={opener}>
      <div className="cascade flex flex-col gap-7 p-4 pb-8 wide:p-6">
        <div className="flex items-center gap-4">
          <PersonFace person={me} className="w-20 shrink-0 rounded-2xl!" />
          <div className="min-w-0">
            <p className="truncate text-2xl font-extrabold">{me.name}</p>
            <p className="text-muted">Рейтинг <b className="text-ink tabular-nums">{me.rating}</b>, {me.games ? `${me.games} ${plural(me.games, "партия", "партии", "партий")}` : "партий на рейтинг ещё не было"}</p>
          </div>
        </div>
        <Ask row label="Новый ник" button="Сменить" hint="Друзья и рейтинг останутся" send={rename} field={{ maxLength: 16, autoComplete: "nickname", autoCapitalize: "off" }}
          check={(name) => (name === me.name ? "Это и есть твой ник" : nameProblem(name))} />
        <Code />
      </div>
    </Sheet>
  );
}

const clock = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

function Code() {
  const [code, setCode] = useState<{ code: string; until: number } | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "old">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => { setCode(null); setState("old"); }, Math.max(0, code.until - Date.now()));
    return () => clearTimeout(timer);
  }, [code]);

  async function ask() {
    setState("busy");
    setError(null);
    try {
      setCode(await linkCode());
    } catch (problem) {
      setError((problem as Error).message);
    }
    setState("idle");
  }

  return (
    <section>
      <h3 className="text-lg font-bold">Войти на другом устройстве</h3>
      <p className="mt-1 text-muted">Открой там «Друзья», нажми «Уже есть ник на другом устройстве» и введи код.</p>
      <div className="mt-3 grid min-h-21 place-items-center rounded-2xl bg-panel p-4 text-center" aria-live="polite">
        {code ? (
          <div>
            <p className="text-3xl font-extrabold tracking-[0.15em] whitespace-nowrap tabular-nums select-all tiny:text-2xl">{code.code.replace(/^(.{4})(.{4})$/, "$1 $2")}</p>
            <p className="mt-1 text-sm text-muted">Действует до {clock.format(code.until)}</p>
          </div>
        ) : (
          <div className="grid justify-items-center gap-2">
            {(error || state === "old") && <p className={error ? "text-[#f08a78]" : "text-muted"}>{error ?? "Прежний код больше не действует"}</p>}
            <button type="button" className="btn" disabled={state === "busy"} onClick={() => void ask()}>{state === "busy" ? "Получаю…" : "Показать код"}</button>
          </div>
        )}
      </div>
    </section>
  );
}
