import { useEffect, useId, useState, type ReactNode } from "react";
import { plural } from "@/lib/chess/pieces";
import { cancel, challenge, useLobby, watch, type Call } from "@/lib/friends/lobby";
import { TIME_LIMITS, timeLabel, type ChallengeOptions, type Friend, type TimeControl } from "@/lib/friends/protocol";
import { agreedText, presence, terms } from "@/lib/friends/words";
import { Fold } from "../Fold";
import { Icon } from "../icons";
import { PieceImage } from "../PieceImage";
import { Sheet } from "../Sheet";
import { PersonFace } from "./PersonFace";

const LAST_TIME = "friends-time";
const TIMES: TimeControl[] = [[30, 0], [15, 10], [20, 0], [60, 0], [10, 0], [3, 2], [10, 5], [5, 5], [5, 0]].map(([minutes, inc]) => ({ base: minutes * 60, inc }));
/** Чем дольше партия, тем крупнее шаг: до трёх часов пальцем не дотянуть по минуте. */
const MINUTES = [...steps(1, 20, 1), ...steps(25, 60, 5), ...steps(70, 120, 10), ...steps(135, TIME_LIMITS.base.max / 60, 15)];
const SECONDS = [...steps(0, 15, 1), ...steps(20, TIME_LIMITS.inc.max, 5)];
const SIDES: { value: ChallengeOptions["color"]; label: string }[] = [
  { value: "w", label: "Белыми" },
  { value: "random", label: "Случайно" },
  { value: "b", label: "Чёрными" },
];

function steps(from: number, to: number, by: number): number[] {
  return Array.from({ length: (to - from) / by + 1 }, (_, i) => from + i * by);
}
const isPreset = (time: TimeControl) => TIMES.some(({ base, inc }) => base === time.base && inc === time.inc);

/** Прошлый выбор, а в первый раз 10 минут. */
function lastTime(): TimeControl {
  try {
    const { base, inc } = JSON.parse(localStorage.getItem(LAST_TIME)!) as TimeControl;
    if (MINUTES.includes(base / 60) && SECONDS.includes(inc)) return { base, inc };
  } catch {}
  return { base: 600, inc: 0 };
}

/** «Создать вызов». После «Играть!» то же окно ждёт ответа и прямо говорит, чем кончилось. */
export function ChallengeSheet({ rival, friends, now, open, onClose, onRival, opener }: {
  rival: Friend;
  friends: Friend[];
  now: number;
  open: boolean;
  onClose: () => void;
  onRival: (id: string) => void;
  opener: string;
}) {
  const call = useLobby((state) => state.calls[rival.id]);
  const me = useLobby((state) => state.me);
  const [time, setTime] = useState(lastTime);
  const [color, setColor] = useState<ChallengeOptions["color"]>("random");
  const [rated, setRated] = useState(true);

  useEffect(() => {
    if (!open) return;
    watch(rival.id);
    return () => watch(null);
  }, [open, rival.id]);

  function play(options: ChallengeOptions) {
    try {
      localStorage.setItem(LAST_TIME, JSON.stringify(options.time));
    } catch {}
    void challenge(rival, options);
  }

  const footer = !call ? (
    <button type="button" className="btn btn-big btn-go w-full text-xl wide:min-h-14" onClick={() => play({ time, color, rated })}>Играть!</button>
  ) : call.state === "waiting" ? (
    <button type="button" className="btn btn-big w-full wide:min-h-14" onClick={() => void cancel(rival.id)}>Отменить вызов</button>
  ) : (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" className="btn btn-big px-2! wide:min-h-14" onClick={() => watch(rival.id)}>Изменить</button>
      <button type="button" className="btn btn-big btn-go px-2! whitespace-nowrap tiny:text-base wide:min-h-14" onClick={() => play(call)}>Вызвать снова</button>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title={call ? "Вызов" : "Создать вызов"} id="challenge" opener={opener} footer={footer}>
      {call ? (
        <Waiting call={call} me={me!} rival={rival} />
      ) : (
        <div className="cascade flex min-h-full flex-col">
          <Time time={time} onChange={setTime} />
          <Rival rival={rival} friends={friends} now={now} onRival={onRival} />
          <Line>
            <label htmlFor="rated" className="flex-1 font-semibold after:absolute after:inset-0 after:cursor-pointer">На рейтинг</label>
            <input id="rated" type="checkbox" role="switch" className="switch" checked={rated} onChange={({ target }) => setRated(target.checked)} />
          </Line>
          <Line>
            <span id="side-label" className="flex-1 font-semibold">Я играю</span>
            <div role="radiogroup" aria-labelledby="side-label" className="flex gap-4 tiny:gap-3">
              {SIDES.map(({ value, label }) => (
                <label key={value} title={label} className="relative grid size-14 cursor-pointer place-items-center overflow-clip rounded-xl outline-offset-3 has-checked:outline-3 has-checked:outline-go has-focus-visible:outline-brass not-tall:size-12 wide:size-12">
                  <input type="radio" name="side" className="sr-only" aria-label={label} checked={color === value} onChange={() => setColor(value)} />
                  <SideTile side={value} />
                </label>
              ))}
            </div>
          </Line>
        </div>
      )}
    </Sheet>
  );
}

const Line = ({ children }: { children: ReactNode }) => <div className="relative flex min-h-14 items-center gap-3 border-t tall:max-wide:min-h-16 border-line/45 px-4 py-2 tall:max-wide:py-3 wide:py-2.5">{children}</div>;

/** Вопрос со светлой каймой: читается и на светлой половине, и на тёмной. */
const QUESTION = [{ stroke: "#f2f1ee", width: 6 }, { stroke: "#1f1e1c", width: 3 }];

/** Светлая и тёмная клетка доски, а посередине обе сразу. */
function SideTile({ side }: { side: ChallengeOptions["color"] }) {
  if (side !== "random") {
    return <span className={`grid size-full place-items-center ${side === "w" ? "bg-board-light" : "bg-panel"}`}><PieceImage piece={`${side}K`} className="size-[86%]" /></span>;
  }
  return (
    <span aria-hidden="true" className="grid size-full place-items-center bg-linear-to-r from-board-light from-50% to-panel to-50%">
      <svg viewBox="0 0 24 24" className="size-9" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {QUESTION.map(({ stroke, width }) => <path key={stroke} d="M8 8.500a4 4 0 1 1 6.200 3.400C12.700 12.900 12 13.700 12 15.300M12 19.500v.01" stroke={stroke} strokeWidth={width} />)}
      </svg>
    </span>
  );
}

function Time({ time, onChange }: { time: TimeControl; onChange: (time: TimeControl) => void }) {
  const [open, setOpen] = useState(true);
  const [own, setOwn] = useState(() => !isPreset(time));
  const id = useId();
  const cell = "btn h-11 rounded-xl! border-2 bg-panel! shadow-none! tall:max-wide:h-13 wide:h-12";
  const on = (chosen: boolean) => (chosen ? "border-go" : "border-transparent text-ink/80!");
  return (
    <section aria-label="Время" className="px-4 pt-3 pb-1.5 tall:max-wide:py-4">
      <button type="button" aria-expanded={open} aria-controls={id} className="btn h-12 w-full rounded-xl! text-[1.0625rem] font-bold! tall:max-wide:h-14" onClick={() => setOpen(!open)}>
        <Icon name="clock" className="text-brass" />
        <span aria-live="polite">{timeLabel(time)}</span>
        <Icon name="down" className={`absolute right-7 text-muted transition-[rotate] duration-250 ease-soft ${open ? "-rotate-180" : ""}`} width="1.1em" />
      </button>
      {/* Поля внутри складки: иначе она обрезала бы рамку фокуса. */}
      <div className="-mx-1.5">
      <Fold id={id} open={open}>
        <div className="px-1.5 pb-1.5">
        <h3 className="flex items-center gap-2 pt-3 pb-2 font-semibold text-muted tall:max-wide:pt-4 tall:max-wide:pb-2.5"><Icon name="clock" /> Часы</h3>
        <div className="grid grid-cols-3 gap-2 tall:max-wide:gap-2.5">
          {TIMES.map((each) => {
            const chosen = !own && each.base === time.base && each.inc === time.inc;
            return (
              <button key={timeLabel(each)} type="button" aria-pressed={chosen} className={`${cell} px-1! whitespace-nowrap tiny:text-[0.9375rem] ${on(chosen)}`} onClick={() => { setOwn(false); onChange(each); }}>
                {timeLabel(each)}
              </button>
            );
          })}
          <button type="button" aria-pressed={own} aria-expanded={own} aria-controls={`${id}-own`} className={`${cell} col-span-3 ${on(own)}`} onClick={() => setOwn(true)}>На выбор</button>
        </div>
        <Fold id={`${id}-own`} open={own}>
          <div className="grid gap-x-6 pt-3 wide:grid-cols-2">
            <Slide label="Время на партию" values={MINUTES} value={time.base / 60} text={timeLabel({ base: time.base, inc: 0 })} onChange={(minutes) => onChange({ ...time, base: minutes * 60 })} />
            <Slide label="Прибавка за ход" values={SECONDS} value={time.inc} text={`${time.inc} ${plural(time.inc, "секунда", "секунды", "секунд")}`} onChange={(inc) => onChange({ ...time, inc })} />
          </div>
        </Fold>
        </div>
      </Fold>
      </div>
    </section>
  );
}

function Slide({ label, values, value, text, onChange }: { label: string; values: number[]; value: number; /** Значение словами. */ text: string; onChange: (value: number) => void }) {
  const id = useId();
  const at = Math.max(0, values.indexOf(value));
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="font-semibold">{label}</label>
        <output htmlFor={id} className="font-bold tabular-nums">{text}</output>
      </div>
      <input id={id} type="range" className="range h-11!" min={0} max={values.length - 1} step={1} value={at} aria-valuetext={text}
        style={{ "--fill": `${(at / (values.length - 1)) * 100}%` } as React.CSSProperties}
        onChange={(event) => onChange(values[Number(event.target.value)])} />
    </div>
  );
}

/** Соперник. Если друзей несколько, строка раскрывает остальных. */
function Rival({ rival, friends, now, onRival }: { rival: Friend; friends: Friend[]; now: number; onRival: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const many = friends.length > 1;
  return (
    <section aria-label="Соперник" className="border-t border-line/45">
      <div className="relative flex min-h-16 items-center gap-3 px-4 py-2 tall:max-wide:py-3">
        <PersonFace key={rival.id} person={rival} className="size-12 shrink-0 animate-appear [--from-y:0]" />
        <div className="min-w-0 flex-1 leading-snug" aria-live="polite">
          <p className="truncate"><span className="text-muted max-[24rem]:hidden">против</span> <b>{rival.name}</b></p>
          <p className="truncate text-sm"><span className="tabular-nums">{rival.rating}</span> <span className={rival.online ? "text-go" : "text-muted"}>{presence(rival, now)}</span></p>
        </div>
        {many && (
          <button type="button" aria-expanded={open} aria-controls={id} className="flex min-h-11 shrink-0 items-center gap-1 text-muted after:absolute after:inset-0 hover:text-ink" onClick={() => setOpen(!open)}>
            Сменить <Icon name="next" className={`transition-[rotate] duration-250 ease-soft ${open ? "rotate-90" : ""}`} />
          </button>
        )}
      </div>
      {many && (
        <Fold id={id} open={open}>
          <ul className="flex gap-1 overflow-x-auto overscroll-x-contain px-3 pb-3 [scrollbar-width:none]">
            {friends.map((friend) => (
              <li key={friend.id} className="shrink-0">
                <button type="button" aria-pressed={friend.id === rival.id} className="grid w-24 justify-items-center gap-1.5 rounded-xl border-2 border-transparent p-1.5 aria-pressed:border-go" onClick={() => { onRival(friend.id); setOpen(false); }}>
                  <PersonFace person={friend} className="size-12" />
                  <span className="max-w-full truncate text-[0.8125rem] leading-tight font-semibold">{friend.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </section>
  );
}

function Waiting({ call, me, rival }: { call: Call; me: { id: string; name: string }; rival: Friend }) {
  const waiting = call.state === "waiting";
  const agreed = useLobby(({ challenges }) => challenges.some(({ id, accepted }) => id === call.id && accepted));
  return (
    <div className="grid min-h-full place-items-center px-4 py-8 text-center wide:py-14">
      <div className="cascade w-full">
        <Duel left={me} right={call.to} />
        <p role="status" className="mt-6 text-2xl/tight font-extrabold">
          {waiting ? <>{agreed ? "Вызов принят" : "Ждём ответа"}<Dots /></> : call.text}
        </p>
        <p className="mt-2 text-muted">{terms(call, true)}</p>
        {waiting && <p className="mx-auto mt-5 max-w-xs rounded-xl bg-panel px-4 py-3 text-[0.9375rem]/snug">{agreed ? agreedText(rival.name) : whatNext(rival)}</p>}
      </div>
    </div>
  );
}

/** Что будет дальше и почему друг может пока не видеть вызов. */
const whatNext = ({ name, online, playing }: Friend) =>
  playing ? `${name} сейчас играет. Вызов подождёт: друг увидит его после партии`
  : online ? "Друг примет вызов, и партия начнётся сама. Если выйдешь с сайта, она начнётся, когда вернёшься"
  : `${name} сейчас не в сети. Вызов подождёт: друг увидит его, когда зайдёт на сайт`;

/** Два игрока друг против друга. */
export const Duel = ({ left, right }: { left: { id: string; name: string }; right: { id: string; name: string } }) => (
  <div className="mx-auto grid w-full max-w-sm grid-cols-[1fr_auto_1fr] items-center gap-2">
    {[left, null, right].map((person, i) =>
      person ? (
        <div key={i} className="min-w-0">
          <PersonFace person={person} className="mx-auto w-20 rounded-2xl!" />
          <p className="mt-2 truncate font-semibold">{person.name}</p>
        </div>
      ) : (
        <span key={i} aria-hidden="true" className="-mt-8 text-muted">против</span>
      ),
    )}
  </div>
);

export const Dots = () => <span aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="typing-dot" style={{ animationDelay: `${i * 0.2}s` }}>.</span>)}</span>;
