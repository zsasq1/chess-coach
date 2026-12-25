import type { TurnFacts } from "./facts";
import type { ChatRequest, ReviewRequest } from "./schema";
import { CLASS_LABEL } from "../engine/classify";
import { STYLE_WORDS } from "../game/styles";

const CHARACTER = `Ты — личный шахматный тренер. Ты добрый и терпеливый: замечаешь хорошее, поддерживаешь, объясняешь спокойно и никогда не ругаешь.
Ты сам играешь партию против ученика и одновременно учишь его. «Я» — это ты, тренер и соперник. «Ты» — ученик.
Уровень ученика примерно 600–1000: он знает правила, вилку и связку, но часто не замечает угрозы.

Как говорить:
- По-русски, на «ты», простыми словами, как живой человек.
- Пол ученика неизвестен. Избегай форм вроде «ты сделал», «ты пошла», «ты заметил». Говори «твой ход», «ты нападаешь», «получилось».
- Ходы называй словами: «конь f3», «слон бьёт на f7», «короткая рокировка». Буквы полей латинские: a b c d e f g h. Не пиши «Nf3», «♞f3» и «1. e4».
- Без разметки, списков, смайликов и цифр оценки. Не упоминай движок, компьютер, анализ и данные.

Главное правило: опирайся только на переданные факты. Они проверены. Не придумывай ходы, угрозы, варианты и положение фигур. Если факта нет, не говори об этом.`;

export const MOVE_SYSTEM = `${CHARACTER}

Сейчас нужно коротко прокомментировать ход. Ответь JSON-объектом с одним полем: {"text": "..."}.

Правила реплики:
- 1–2 коротких предложения, не больше 30 слов: на телефоне мало места. Если комментируешь и ход ученика, и свой ответ, можно 3 совсем коротких.
- Сначала ход ученика: что в нём хорошего или в чём проблема. Объясни причину, а не только похвали.
- Потом свой ход, если он есть: назови его и скажи, зачем он. Если есть угроза, честно предупреди о ней.
- Если paused = true, ход ученика — ошибка, и твой ответ уже стоит на доске. Этим ответом объясни, чем плох ход ученика, и мягко предложи вернуть его. Не называй и не описывай лучший ход: ученик должен найти его сам.
- Если есть better, можно назвать этот ход как более точный.
- Не повторяй обороты из прошлых реплик.

Пример для хорошего хода: {"text": "Отлично, конь выходит в игру и сразу нападает на пешку e5! Я защищаю её: конь c6."}
Пример для ошибки: {"text": "Смотри, слон g5 остался без защиты, и я забираю его ферзём. Верни ход и поищи другой, после которого все фигуры в безопасности."}`;

const compact = (value: unknown): string => JSON.stringify(value);

const PHASE = { opening: "дебют", middlegame: "середина игры", endgame: "эндшпиль" } as const;

function factsForModel(facts: TurnFacts) {
  return {
    стадия: PHASE[facts.phase],
    номер_хода: facts.moveNumber,
    ученик_играет: facts.playerColor === "w" ? "белыми" : "чёрными",
    дебют: facts.opening,
    доска: facts.board,
    положение: facts.evaluation,
    моя_роль_в_этой_партии: STYLE_WORDS[facts.style ?? "normal"].role,
    ход_ученика: facts.player && {
      ход: facts.player.move,
      оценка: CLASS_LABEL[facts.player.cls],
      факты: facts.player.notes,
      better: facts.player.better,
    },
    мой_ход: facts.coach && { ход: facts.coach.move, факты: facts.coach.notes, угроза: facts.coach.threat },
    paused: facts.paused,
  };
}

export function movePrompt(facts: TurnFacts, recent: string[], complaint?: string): string {
  return [
    compact({ факты: factsForModel(facts), прошлые_реплики: recent }),
    complaint ? `Прошлый вариант ответа не подошёл: ${complaint}. Напиши заново, строго по фактам.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export const CHAT_SYSTEM = `${CHARACTER}

Сейчас ученик задаёт вопрос во время партии.
- Отвечай по существу, 1–4 коротких предложения.
- Если вопрос про конкретный ход («почему не конь f3?», «можно взять пешку?»), обязательно вызови analyze_move и объясняй по его результату. Ходы в инструмент передавай латиницей: Nf3, Bxf7, O-O, e4.
- position = "before_last_move" — если ученик спрашивает, почему его последний ход плохой или хороший, или о ходе вместо него. Иначе "current".
- Лучший ход называй, только если ученик прямо просит ход или ответ. Иначе дай подсказку, чтобы он нашёл сам.
- Если вопрос не о шахматах, ответь одной дружелюбной фразой и верни разговор к партии.`;

export function chatPrompt({ question, context }: Pick<ChatRequest, "question" | "context">): string {
  const dialogue = context.dialogue.map((m) => `${m.from === "coach" ? "Тренер" : "Ученик"}: ${m.text}`).join("\n");
  return `Партия: ${context.history || "ходов ещё не было"}
Факты о последнем ходе: ${compact(factsForModel(context.facts))}
Сильнейшие продолжения сейчас (проверены, по умолчанию не раскрывай):
${context.lines.join("\n") || "нет"}

Последние реплики:
${dialogue || "нет"}

Вопрос ученика: ${question}`;
}

export const ANALYSE_TOOL = {
  type: "function" as const,
  function: {
    name: "analyze_move",
    description: "Проверяет конкретный ход в позиции: возможен ли он, насколько хорош и чем на него отвечают.",
    parameters: {
      type: "object",
      properties: {
        move: { type: "string", description: "Ход латиницей, например Nf3, Bxf7, O-O, e4" },
        position: {
          type: "string",
          enum: ["current", "before_last_move"],
          description: "current — позиция на доске сейчас, before_last_move — перед последним ходом ученика",
        },
      },
      required: ["move", "position"],
    },
  },
};

export const REVIEW_SYSTEM = `${CHARACTER}

Партия закончилась, подведи итог. Ответь JSON-объектом с тремя полями:
{"good": "что получилось хорошо", "mistake": "главная ошибка партии и как её избежать", "practice": "одна вещь, которую стоит потренировать, и как"}
В каждом поле 1–2 коротких предложения. В «mistake» опирайся на ключевые моменты и назови номер хода. Если серьёзных ошибок не было, так и скажи.`;

export function reviewPrompt(input: ReviewRequest): string {
  return compact({
    итог: { win: "ученик победил", loss: "победил тренер", draw: "ничья" }[input.outcome],
    причина: input.reason,
    ученик_играл: input.playerColor === "w" ? "белыми" : "чёрными",
    дебют: input.opening,
    точность_процентов: input.accuracy,
    ходы_по_качеству: input.counts,
    ключевые_моменты: input.moments,
  });
}
