import type { Metadata } from "next";
import { LessonsScreen } from "@/components/LessonsScreen";

export const metadata: Metadata = { title: "Уроки" };

export default function Page() {
  return <LessonsScreen />;
}
