import type { Metadata } from "next";
import { PuzzlesScreen } from "@/components/PuzzlesScreen";

export const metadata: Metadata = { title: "Задачи" };

export default function Page() {
  return <PuzzlesScreen />;
}
