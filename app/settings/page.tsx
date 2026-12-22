import type { Metadata } from "next";
import { SettingsScreen } from "@/components/SettingsScreen";

export const metadata: Metadata = { title: "Настройки" };

export default function Page() {
  return <SettingsScreen />;
}
