import { readJson, route } from "@/lib/api";
import { writeMove } from "@/lib/coach/ai";
import { getAi } from "@/lib/coach/llm";
import { moveRequest } from "@/lib/coach/schema";

export const maxDuration = 30;

export const POST = route(async (request) => {
  const input = await readJson(request, moveRequest);
  return Response.json(await writeMove(await getAi(), input, request.signal));
});
