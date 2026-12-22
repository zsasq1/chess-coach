import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewScreen } from "@/components/ReviewScreen";

export const metadata: Metadata = { title: "Разбор партии" };

export default function Page() {
  return (
    <Suspense>
      <ReviewScreen />
    </Suspense>
  );
}
