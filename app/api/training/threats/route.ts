import { z } from "zod";
import { trainingRoute } from "@/lib/training/route";
import type { ThreatsProgress } from "@/lib/training/threats";

const shape: z.ZodType<ThreatsProgress> = z.object({ solved: z.array(z.string().max(20)).max(1000) });

export const { GET, PUT } = trainingRoute("threats", shape);
