import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = { title: "Вход" };

export default function Page() {
  return (
    <main className="mx-auto flex min-h-[var(--screen)] max-w-md flex-col justify-center p-5">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
