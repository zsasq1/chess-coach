import type { Metadata } from "next";
import { Suspense } from "react";
import { PuzzlesScreen } from "@/components/PuzzlesScreen";

export const metadata: Metadata = { title: "Задачи" };

export default function Page() {
  return (
    <Suspense>
      <PuzzlesScreen />
    </Suspense>
  );
}
