import type { Metadata } from "next";
import { GamesScreen } from "@/components/GamesScreen";

export const metadata: Metadata = { title: "Партии" };

export default function Page() {
  return <GamesScreen />;
}
