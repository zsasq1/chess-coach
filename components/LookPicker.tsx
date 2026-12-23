"use client";

import { pieceUrl, useLook } from "@/lib/look";
import { BOARD_IMAGE, PieceImage } from "./PieceImage";

const PREVIEW = ["bR", "bN", "bQ", "bK", "wP", "wB", "wN", "wK"];
const title = (name: string) => name.replace(/\.\w+$/, "").replaceAll("_", " ");

/** Выбор доски и фигур. Чужие картинки остаются в этом браузере. */
export function LookPicker() {
  const { source, board, set, busy, error, connect, pickBoard, pickSet, disconnect } = useLook();
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Доска и фигуры</h2>
      <div
        data-testid="look-preview"
        className="grid w-full max-w-sm grid-cols-4 overflow-hidden rounded-md"
        // Видна половина доски в ширину и четверть в высоту.
        style={{ background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 200% 400%` }}
      >
        {PREVIEW.map((piece) => <PieceImage key={piece} piece={piece} />)}
      </div>
      {source ? (
        <div className="mt-4 flex animate-appear flex-col gap-4">
          <div>
            <label htmlFor="look-board" className="font-semibold">Доска</label>
            <select
              id="look-board"
              className="field mt-1.5"
              value={board ?? ""}
              disabled={busy}
              onChange={(event) => void pickBoard(event.target.value || null)}
            >
              <option value="">Стандартная</option>
              {source.boards.map((name) => <option key={name} value={name}>{title(name)}</option>)}
            </select>
          </div>
          <details>
            <summary className="btn list-none">Фигуры: {set ? title(set) : "стандартные"}</summary>
            <div role="group" aria-label="Фигуры" className="cascade mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
              <SetButton name="Стандартные" chosen={!set} busy={busy} onPick={() => void pickSet(null)} />
              {source.sets.map((name) => (
                <SetButton
                  key={name}
                  name={title(name)}
                  chosen={set === name}
                  busy={busy}
                  samples={[pieceUrl(source.repo, name, "wN"), pieceUrl(source.repo, name, "bK")]}
                  onPick={() => void pickSet(name)}
                />
              ))}
            </div>
          </details>
          <button type="button" className="btn self-start" disabled={busy} onClick={() => void disconnect()}>
            Вернуть стандартный вид
          </button>
        </div>
      ) : (
        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void connect(String(new FormData(event.currentTarget).get("link")));
          }}
        >
          <label className="font-semibold">
            Ссылка на репозиторий с картинками
            <input className="field mt-1.5 font-normal" name="link" inputMode="url" autoComplete="off" autoCapitalize="none" placeholder="https://github.com/автор/проект" required />
          </label>
          <p className="text-sm text-muted">
            Доски должны лежать в папке boards, фигуры в папке pieces. Картинки загрузятся с GitHub только в этот браузер.
          </p>
          <button type="submit" className="btn self-start" disabled={busy}>Найти доски и фигуры</button>
        </form>
      )}
      <p role="status" className="mt-3 text-muted empty:hidden">{busy ? "Загружаю…" : ""}</p>
      {error && <p role="alert" className="mt-3 text-alarm">{error}.</p>}
    </section>
  );
}

function SetButton({ name, samples, chosen, busy, onPick }: {
  name: string;
  samples?: string[];
  chosen: boolean;
  busy: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      disabled={busy}
      onClick={onPick}
      className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg bg-raised p-2 text-sm hover:brightness-110 aria-pressed:outline-3 aria-pressed:outline-go"
    >
      {samples && (
        <span className="flex overflow-hidden rounded">
          {/* eslint-disable-next-line @next/next/no-img-element -- картинки чужие, сжимать их на сервере нельзя */}
          {samples.map((url) => <img key={url} src={url} alt="" loading="lazy" crossOrigin="anonymous" className="size-10 odd:bg-board-dark even:bg-board-light" />)}
        </span>
      )}
      {name}
    </button>
  );
}
