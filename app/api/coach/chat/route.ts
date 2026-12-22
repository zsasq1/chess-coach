import { readJson, route } from "@/lib/api";
import { streamChat } from "@/lib/coach/ai";
import { getAi } from "@/lib/coach/llm";
import { chatRequest } from "@/lib/coach/schema";

export const maxDuration = 120;

export const POST = route(async (request) => {
  const input = await readJson(request, chatRequest);
  return streamChat(await getAi(), input, request.signal);
});
