"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/** Ссылка из списка: заранее грузит страницу только при наведении, касании или фокусе. */
export function IntentLink({ onMouseEnter, onTouchStart, onFocus, ...props }: ComponentProps<typeof Link>) {
  const [active, setActive] = useState(false);
  const wake = () => setActive(true);
  return (
    <Link
      {...props}
      prefetch={active ? null : false}
      onMouseEnter={(e) => {
        wake();
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        wake();
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        wake();
        onFocus?.(e);
      }}
    />
  );
}
