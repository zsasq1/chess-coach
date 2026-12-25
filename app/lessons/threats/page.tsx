import type { Metadata } from "next";
import { ThreatsScreen } from "@/components/training/ThreatsScreen";

export const metadata: Metadata = { title: "Что задумал соперник?" };

export default function Page() {
  return <ThreatsScreen />;
}
