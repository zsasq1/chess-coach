"use client";

import { useEffect } from "react";
import { PageBody, Problem } from "@/components/Page";

/** Чаще всего сюда приводит часть сайта, которая не скачалась: пропала сеть или вышла новая версия. Поможет только полная перезагрузка. */
export default function ErrorPage({ error }: { error: unknown }) {
  useEffect(() => console.error(error), [error]);
  return (
    <PageBody title="Страница не открылась">
      <Problem text="Проверь интернет и попробуй снова. Сохранённые партии на месте." onRetry={() => location.reload()} />
    </PageBody>
  );
}
