"use client";

import { useSettings } from "@/lib/game/settings";
import { speak, unlockVoice } from "@/lib/voice";
import { VOICE_SIZE, VOICES, type VoiceName } from "@/lib/voice/files";
import { useVoice } from "@/lib/voice/neural";

const MB = Math.round(VOICE_SIZE / 1e6);
const title = (voice: VoiceName) => `${voice[0] === "M" ? "Мужской" : "Женский"} ${voice[1]}`;
const SORTED = [...VOICES.filter((name) => name[0] === "M"), ...VOICES.filter((name) => name[0] === "F")];

/** Живой голос хранится на устройстве, поэтому выбирается на каждом отдельно. */
export function VoicePicker() {
  const { voice, progress, error, install, choose, remove } = useVoice();
  const { coachName, loaded, voice: on } = useSettings();

  function listen() {
    unlockVoice();
    speak(`Привет! Я ${coachName}. Конь на f3 выходит в игру и нападает на пешку e5. Отличное начало!`);
  }

  return (
    <section>
      <h2 className="mb-1 text-xl font-bold">Живой голос</h2>
      {loaded && !on && <p className="mb-3 text-brass">Сейчас тренер молчит. Голос и сообщения включаются ниже, в списке «Партия и доска».</p>}
      {progress !== null ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted">
            {progress < 1 ? `Скачиваю: ${Math.round(progress * MB)} из ${MB} МБ. Не закрывай страницу.` : "Запускаю голос…"}
          </p>
          <progress className="h-2 w-full accent-go" value={progress} max={1} aria-label="Загрузка голоса" />
        </div>
      ) : voice ? (
        <div className="flex flex-col gap-4">
          <p className="text-muted">Голос скачан и работает прямо на этом устройстве.</p>
          <div>
            <label htmlFor="voice-name" className="font-semibold">Голос</label>
            <select
              id="voice-name"
              className="field mt-1.5"
              value={voice}
              onChange={(event) => {
                void choose(event.target.value as VoiceName);
                listen();
              }}
            >
              {SORTED.map((name) => <option key={name} value={name}>{title(name)}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-go" onClick={listen}>Послушать</button>
            <button type="button" className="btn" onClick={() => void remove()}>Удалить голос</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted">
            {on && "Сейчас говорит голос браузера. "}Живой голос звучит естественнее{on ? "" : ", чем голос браузера"}. Он скачивается один раз ({MB} МБ, лучше по Wi-Fi) и остаётся на этом устройстве.
          </p>
          <button type="button" className="btn btn-go" onClick={() => void install()}>Скачать живой голос</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-alarm">{error}.</p>}
    </section>
  );
}
