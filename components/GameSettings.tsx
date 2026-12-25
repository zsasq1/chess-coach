"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { useSettings } from "@/lib/game/settings";
import type { Settings } from "@/lib/game/types";
import { buzz, canVibrate } from "@/lib/haptics";
import { speak } from "@/lib/voice";
import { Icon } from "./icons";
import { Sheet } from "./Sheet";

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
type Row = {
  field: Toggle;
  label: string;
  hint?: string;
  /** Только о тренере: в партии с ботом ничего не меняет. */
  coach?: true;
};

const PREMOVES: { value: Settings["premove"]; label: string }[] = [
  { value: "off", label: "Нет" },
  { value: "one", label: "Один" },
  { value: "many", label: "Несколько" },
];
const PREMOVE_HINT =
  "Можно пойти, пока думает соперник: поля станут красными. После его хода твой сделается сам, а если он уже невозможен, отменится. Передумать легко: нажми на пустое поле.";

const GAME: Row[] = [
  { field: "hideLevel", label: "Скрыть уровень тренера во время партии", coach: true },
  { field: "confirmMoves", label: "Подтверждать каждый ход", hint: "Под доской появятся кнопки «Отменить» и «Подтвердить». Соперник ответит только после подтверждения." },
  { field: "autoQueen", label: "Превращаться в ферзя", hint: "Пешка на последнем поле сразу станет ферзём, без вопроса. Если в задаче нужна другая фигура, вопрос останется." },
  { field: "legalMoves", label: "Показывать допустимые ходы" },
  { field: "lastMove", label: "Подсветка последнего хода" },
  { field: "fastAnimation", label: "Ускоренная анимация", hint: "Фигуры двигаются вдвое быстрее, и соперник отвечает раньше." },
  { field: "haptics", label: "Виброотклик", hint: "Телефон коротко вздрагивает при каждом ходе, а при взятии и шахе чуть сильнее." },
];
const COACH: Row[] = [
  {
    field: "voice", coach: true, label: "Голос и сообщения тренера",
    hint: "Тренер говорит вслух и пишет в облачке. Если выключить, он молчит и отвечает, только когда спросишь: в чате или кнопкой «Подсказка».",
  },
  { field: "evalBar", label: "Шкала оценки", hint: "Полоска у доски показывает, у кого сейчас лучше." },
  { field: "arrows", coach: true, label: "Стрелки", hint: "Тренер рисует на доске угрозы и идеи." },
  { field: "badges", coach: true, label: "Значки ходов", hint: "Значок на поле говорит, каким был ход: лучший, хороший, неточность, ошибка или зевок." },
];

/** Настройки партии в окне. bot — партия с ботом: строк о тренере нет. */
export function SettingsSheet({ open, onClose, opener, bot }: { open: boolean; onClose: () => void; opener: string; bot?: boolean }) {
  const error = useSettings((state) => state.error);
  return (
    <Sheet open={open} onClose={onClose} title="Настройки партии" id="game-settings" opener={opener}>
      {error && <p role="alert" className="bg-alarm/20 px-4 py-3 text-[0.9375rem]">{error}</p>}
      <SettingsList cascade bot={bot} />
      <Link href="/settings" className="flex min-h-14 items-center justify-between border-t-8 border-panel px-4 font-semibold hover:bg-raised/40">
        Все настройки <Icon name="next" className="text-muted" />
      </Link>
    </Sheet>
  );
}

/** Шестерёнка, которая открывает окно. */
export function SettingsButton({ id, className = "", onClick }: { id: string; className?: string; onClick: (id: string) => void }) {
  return (
    <button
      type="button"
      id={id}
      aria-label="Настройки партии"
      aria-haspopup="dialog"
      title="Настройки партии"
      className={`grid size-11 shrink-0 place-items-center rounded-lg text-[1.125rem] text-muted hover:text-ink ${className}`}
      onClick={() => onClick(id)}
    >
      <Icon name="gear" className="gear" />
    </button>
  );
}

/** Строки с переключателями: одни и те же в окне и в разделе «Настройки». */
export function SettingsList({ cascade = false, bot = false }: { cascade?: boolean; bot?: boolean }) {
  const rows = (all: Row[]) => all.filter(({ coach }) => !bot || !coach).map((row) => <Switch key={row.field} {...row} />);
  return (
    <div className={cascade ? "cascade" : ""}>
      <Premove />
      {rows(GAME)}
      <div className="h-2 bg-panel" />
      {rows(COACH)}
    </div>
  );
}

function Switch({ field, label, hint }: Row) {
  const settings = useSettings();
  const id = useId();
  // До загрузки настроек телефон ещё не известен: страница собрана заранее.
  const unable = field === "haptics" && settings.loaded && !canVibrate();
  return (
    <Line
      label={<label htmlFor={id} className="[text-wrap-style:balance] after:absolute after:inset-0 after:cursor-pointer">{label}</label>}
      name={label}
      hint={unable ? undefined : hint}
      note={unable && "На айфоне сайты не могут включать вибрацию"}
    >
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={settings[field] && !unable}
        disabled={!settings.loaded || unable}
        onChange={({ target: { checked } }) => {
          void settings.change({ [field]: checked });
          if (field === "voice" && checked) speak("Теперь я говорю вслух.");
          if (field === "haptics" && checked) buzz();
        }}
      />
    </Line>
  );
}

/** Значение справа, а выбор раскрывается под строкой. */
function Premove() {
  const { premove, loaded, change } = useSettings();
  const [open, setOpen] = useState(false);
  const id = useId();
  const label = "Предварительный ход";
  const chosen = PREMOVES.find(({ value }) => value === premove)!.label;
  return (
    <>
      <Line
        label={
          <button type="button" aria-label={`${label}: ${chosen}`} aria-expanded={open} aria-controls={id} className="text-left after:absolute after:inset-0" onClick={() => setOpen(!open)}>
            {label}
          </button>
        }
        name={label}
        hint={PREMOVE_HINT}
        first
      >
        <span aria-hidden="true" className="flex items-center gap-1 text-muted">
          {chosen}
          <Icon name="next" className={`transition-[rotate] duration-250 ease-soft ${open ? "rotate-90" : ""}`} />
        </span>
      </Line>
      <Fold id={id} open={open}>
        <div role="radiogroup" aria-label={label} className="mx-4 mb-3 grid grid-cols-3 gap-1 rounded-xl bg-panel p-1">
          {PREMOVES.map(({ value, label }) => (
            <label
              key={value}
              className="grid h-11 cursor-pointer place-items-center rounded-lg font-semibold text-muted transition-colors duration-200 has-checked:bg-raised has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-brass"
            >
              <input type="radio" name={id} className="sr-only" checked={premove === value} disabled={!loaded} onChange={() => void change({ premove: value })} />
              {label}
            </label>
          ))}
        </div>
      </Fold>
    </>
  );
}

/** Строка списка. Нажимается вся, кроме кружка с вопросом: он раскрывает пояснение. */
function Line({ label, name, hint, note, first = false, children }: {
  label: ReactNode;
  name: string;
  hint?: string;
  /** Видно всегда. */
  note?: string | false;
  first?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={first ? "" : "border-t border-line/45"}>
      <div className="relative flex min-h-15 items-center gap-3 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center text-[1.0625rem] leading-snug font-semibold">
            {label}
            {hint && (
              <button
                type="button"
                aria-label={`Что такое «${name}»?`}
                aria-expanded={open}
                aria-controls={id}
                className="relative z-1 -my-2 -mr-3.5 grid size-11 shrink-0 place-items-center"
                onClick={() => setOpen(!open)}
              >
                <span className={`grid size-5 place-items-center rounded-full text-[0.8125rem] leading-none font-extrabold text-ground transition-colors duration-200 ${open ? "bg-ink" : "bg-muted"}`}>?</span>
              </button>
            )}
          </div>
          {note && <p className="mt-0.5 text-[0.9375rem] leading-snug text-muted">{note}</p>}
        </div>
        {children}
      </div>
      {hint && <Fold id={id} open={open}><p className="px-4 pb-3.5 text-[0.9375rem] leading-snug text-muted">{hint}</p></Fold>}
    </div>
  );
}

/** Раскрывается по высоте. Закрытое содержимое недоступно и для клавиатуры. */
function Fold({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  return (
    <div id={id} inert={!open} className="fold" data-open={open || undefined}>
      <div>{children}</div>
    </div>
  );
}
