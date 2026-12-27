import { useId, useState, type ReactNode } from "react";
import { login, register } from "@/lib/friends/connection";
import { nameProblem } from "@/lib/friends/protocol";
import { Pair } from "../Menu";
import { BOARD_IMAGE } from "../PieceImage";

/** Первый вход: одно поле и одна кнопка. Второе устройство входит по коду с первого. */
export function NickForm() {
  const [byCode, setByCode] = useState(false);
  return (
    <div className="cascade mx-auto flex max-w-sm flex-col items-center [&>form]:mt-6 not-tall:[&>form]:mt-4 pt-[clamp(0rem,(100dvh-34rem)/5,3.5rem)] text-center">
      <span className="relative block size-28 overflow-hidden rounded-3xl bg-[length:800%_800%] not-tall:size-20" style={{ backgroundImage: BOARD_IMAGE }}>
        <Pair color="w" />
      </span>
      <h2 className="mt-5 text-2xl font-extrabold not-tall:mt-4">{byCode ? "Вход по коду" : "Играй с друзьями"}</h2>
      <p className="mt-2 text-muted">
        {byCode ? "Открой «Друзья» на другом устройстве, нажми на свой ник и выбери «Показать код»." : "Придумай ник: по нему тебя найдут друзья. Пароль не нужен."}
      </p>
      {byCode ? (
        <Ask key="code" label="Код" button="Войти" busy="Вхожу…" send={(code) => login(code.replace(/\s/g, ""))} hint="Код действует 10 минут"
          field={{ autoComplete: "one-time-code", autoCapitalize: "characters", maxLength: 16, className: "text-center text-xl font-bold tracking-[0.2em] uppercase", autoFocus: true }}
          check={(code) => (code ? null : "Введи код с другого устройства")} />
      ) : (
        <Ask key="name" label="Ник" button="Начать" busy="Начинаю…" send={register} hint="От 3 до 16 знаков: буквы, цифры, дефис"
          field={{ autoComplete: "nickname", autoCapitalize: "off", maxLength: 16 }} check={nameProblem} />
      )}
      <button type="button" className="mt-2 min-h-11 px-3 text-muted underline decoration-line underline-offset-4 hover:text-ink" onClick={() => setByCode(!byCode)}>
        {byCode ? "Выбрать новый ник" : "Уже есть ник на другом устройстве"}
      </button>
    </div>
  );
}

/** Поле с кнопкой. Под полем всегда одна строка: подсказка или ошибка, поэтому ничего не прыгает. */
export function Ask({ label, button, busy, send, hint, field, check, start = "", row = false, done }: {
  label: ReactNode;
  button: string;
  /** Подпись кнопки, пока ждём ответа. Нет — действие видно на экране сразу, и поле очищается. */
  busy?: string;
  send: (value: string) => Promise<void>;
  hint: string;
  field: React.ComponentProps<"input">;
  check: (value: string) => string | null;
  start?: string;
  /** Кнопка справа от поля. */
  row?: boolean;
  done?: () => void;
}) {
  const [value, setValue] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const id = useId();

  async function submit() {
    const text = value.trim().replace(/^@/, "");
    const problem = check(text);
    if (problem) return setError(problem);
    setError(null);
    if (busy) setWaiting(true);
    else setValue("");
    try {
      await send(text);
      done?.();
    } catch (failure) {
      setError((failure as Error).message);
      // Вернули, как было, если за это время не начали вводить другое.
      setValue((now) => now || text);
    }
    setWaiting(false);
  }

  const input = (
    <input
      type="text" autoCorrect="off" spellCheck={false} enterKeyHint="go" {...field}
      id={id}
      className={`field h-12 rounded-xl! ${field.className ?? ""}`}
      value={value}
      disabled={waiting}
      aria-invalid={error !== null}
      aria-describedby={`${id}-hint`}
      onChange={(event) => {
        setValue(event.target.value);
        setError(null);
      }}
    />
  );
  const action = (
    <button type="submit" className={`btn btn-go shrink-0 ${row ? "h-12 rounded-xl!" : "btn-big text-xl wide:min-h-13"}`} disabled={waiting}>{waiting ? busy : button}</button>
  );
  const note = (
    <p id={`${id}-hint`} role={error ? "alert" : undefined} className={`min-h-[1lh] text-[0.9375rem]/snug ${row ? "mt-1.5" : ""} ${error ? "text-[#f08a78]" : "text-muted"}`}>{error ?? hint}</p>
  );
  return (
    <form
      noValidate
      className="w-full text-left"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={id} className="font-semibold">{label}</label>
      {row ? (
        <>
          <div className="mt-1.5 flex gap-2">{input}{action}</div>
          {note}
        </>
      ) : (
        <div className="mt-1.5 grid gap-3">{input}{note}{action}</div>
      )}
    </form>
  );
}
