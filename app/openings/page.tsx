import type { Metadata } from "next";
import { OpeningsScreen } from "@/components/OpeningsScreen";

export const metadata: Metadata = { title: "Дебюты" };

export default function Page() {
  return <OpeningsScreen />;
}
