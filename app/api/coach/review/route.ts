import { readJson, route } from "@/lib/api";
import { writeReview } from "@/lib/coach/ai";
import { getAi } from "@/lib/coach/llm";
import { reviewRequest } from "@/lib/coach/schema";

export const maxDuration = 90;

export const POST = route(async (request) => {
  const input = await readJson(request, reviewRequest);
  return Response.json(await writeReview(await getAi(), input, request.signal));
});
