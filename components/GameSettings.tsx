"use client";

import { Sheet } from "./Sheet";

/** Настройки партии в окне. Заготовка. */
export function SettingsSheet({ open, onClose, opener }: { open: boolean; onClose: () => void; opener: string }) {
  return <Sheet open={open} onClose={onClose} title="Настройки партии" id="game-settings" opener={opener}><p className="p-4">Скоро</p></Sheet>;
}
