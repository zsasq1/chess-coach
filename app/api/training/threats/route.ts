import { z } from "zod";
import { trainingRoute } from "@/lib/training/route";
import type { ThreatsProgress } from "@/lib/training/threats";

const shape: z.ZodType<ThreatsProgress> = z.object({ solved: z.array(z.array(z.string().max(20)).max(200)).max(10) });

export const { GET, PUT } = trainingRoute("threats", shape);
