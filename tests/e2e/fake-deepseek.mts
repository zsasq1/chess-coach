/** Имитация DeepSeek для тестов: отвечает по сети в том же формате. */
import { createServer } from "node:http";

type Mode = "ok" | "lies" | "empty" | "down" | "slow";
let mode: Mode = "ok";
const seen: { system: string; user: string; tools: string[] }[] = [];

const usage = { prompt_tokens: 1200, completion_tokens: 80, total_tokens: 1280, prompt_cache_hit_tokens: 900 };

createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const json = (status: number, body: unknown) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.url === "/mode") {
    mode = JSON.parse(raw).mode;
    return json(200, { mode });
  }
  if (request.url === "/seen") return json(200, seen);
  if (request.url === "/health") return json(200, {});
  const body = JSON.parse(raw);
  const [system, user] = body.messages.map((m: { content: string }) => m.content);
  const toolResults = body.messages.filter((m: { role: string }) => m.role === "tool").map((m: { content: string }) => m.content);
  seen.push({ system, user, tools: toolResults });
  if (mode === "down") return json(500, { error: { message: "down" } });
  if (mode === "slow") await new Promise((resolve) => setTimeout(resolve, 15_000));

  if (body.stream) {
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta: object, finish: string | null = null) =>
      response.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    if (toolResults.length === 0) {
      send({ role: "assistant", reasoning_content: "Проверю ход." });
      send({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "analyze_move", arguments: "" } }] });
      send({ tool_calls: [{ index: 0, function: { arguments: '{"move":"Nc3","position":"current"}' } }] }, "tool_calls");
    } else {
      send({ role: "assistant", content: "Конь c3 — " });
      send({ content: "отличная мысль: он выходит в игру." }, "stop");
    }
    response.write(`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [], usage })}\n\n`);
    response.end("data: [DONE]\n\n");
    return;
  }
  const answer = () => {
    if (mode === "empty") return "   ";
    if (system.includes("подведи итог")) {
      return JSON.stringify({ good: "Дебют получился уверенным.", mistake: "Ферзь остался без защиты.", practice: "Решай задачи на висящие фигуры." });
    }
    if (mode === "lies") return JSON.stringify({ text: "Твой ферзь на a8 уже поставил мат!" });
    return JSON.stringify({ text: user.includes('"paused":true') ? "Живой тренер: подожди, тут опасно." : "Живой тренер: хороший ход, продолжай!" });
  };
  json(200, { id: "1", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: answer() }, finish_reason: "stop" }], usage });
}).listen(Number(process.env.FAKE_PORT ?? 4210));
