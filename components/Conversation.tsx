"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/game/types";
import { Icon } from "./icons";

export const UNSURE_NOTE = "Проверь этот ответ на доске: тренер мог перепутать поле.";

export function Conversation({ chat, name }: { chat: ChatMessage[]; name: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = end.current?.parentElement;
    box?.scrollTo({ top: box.scrollHeight });
  }, [chat]);
  // Реплики въезжают каждая со своей стороны, но только последние: остальные не видны.
  // relative: скрытые подписи «Ты» отсчитывают место от списка, иначе они растягивали всю страницу вниз.
  // Короткий разговор прижат к полю ввода: на телефоне клавиатура сдвигает верх панели за экран.
  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain [--i:0] [&>:nth-last-child(n+11)]:[animation:none]" role="log" aria-label="Разговор с тренером">
      {chat.length === 0 && <p className="m-auto max-w-64 text-center text-muted">Спроси о своём ходе или о позиции на доске.</p>}
      {chat.map((message) => (
        <div
          key={message.id}
          className={
            message.from === "coach"
              ? "mr-8 animate-appear rounded-lg [--from-x:-1.25rem] [--from-y:0] rounded-tl-none bg-raised px-3 py-2 first:mt-auto"
              : "ml-8 animate-appear self-end rounded-lg [--from-x:1.25rem] [--from-y:0] rounded-tr-none bg-go px-3 py-2 text-go-ink first:mt-auto"
          }
        >
          <span className="sr-only">{message.from === "coach" ? `${name}: ` : "Ты: "}</span>
          {message.text || "…"}
          {message.unsure && <p className="mt-1 text-sm text-brass">{UNSURE_NOTE}</p>}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

export function AskForm({
  onAsk, busy, onFocus, placeholder,
}: {
  onAsk: (question: string) => void;
  busy: boolean;
  onFocus?: () => void;
  placeholder: string;
}) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim() || busy) return;
        onAsk(text);
        setText("");
      }}
    >
      <input
        className="field min-w-0 flex-1 rounded-full px-4"
        value={text}
        maxLength={500}
        onChange={(event) => setText(event.target.value)}
        onFocus={onFocus}
        placeholder={placeholder}
        aria-label="Вопрос тренеру"
        enterKeyHint="send"
        autoComplete="off"
      />
      <button type="submit" className="btn btn-go size-11 shrink-0 rounded-full p-0" disabled={busy || !text.trim()} aria-label="Спросить">
        <Icon name="send" />
      </button>
    </form>
  );
}
