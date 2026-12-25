import type { Metadata } from "next";
import { BoardScreen } from "@/components/training/BoardScreen";

export const metadata: Metadata = { title: "Тренажёр доски" };

export default function Page() {
  return <BoardScreen />;
}
