import { z } from "zod";
import type { BoardProgress } from "@/lib/training/board";
import { trainingRoute } from "@/lib/training/route";

const shape: z.ZodType<BoardProgress> = z.object({
  best: z.record(z.string().max(20), z.object({ misses: z.number().int().min(0).max(1000), seconds: z.number().int().min(0).max(100_000) })),
  side: z.enum(["w", "b", "random"]),
  labels: z.boolean(),
});

export const { GET, PUT } = trainingRoute("board", shape);
