import type { Metadata } from "next";
import { BotsScreen } from "@/components/bots/BotsScreen";

export const metadata: Metadata = { title: "Боты" };

export default function Page() {
  return <BotsScreen />;
}
