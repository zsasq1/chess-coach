import { route } from "@/lib/api";
import { aiStatus } from "@/lib/coach/llm";

export const GET = route(async () => Response.json(await aiStatus()));
