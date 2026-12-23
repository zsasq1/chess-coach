"use client";

import type { Report } from "@/lib/game/report";
import { skillOf } from "@/lib/game/skills";
import type { SavedGame } from "@/lib/game/types";
import { Sheet } from "../Sheet";

/** Окно навыков. Заготовка. */
export function SkillsSheet({
  open, onClose, report, onOpen,
}: {
  open: boolean;
  onClose: () => void;
  game: SavedGame;
  report: Report;
  /** Навык, на который нажали: его карточка открыта сразу. */
  focus: string | null;
  /** Перейти к ходу партии. */
  onOpen: (index: number) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Навыки" id="skills" opener="skills-button">
      <ul className="p-4">
        {report.skills.map(({ skill, index }) => (
          <li key={index}><button type="button" className="btn" onClick={() => onOpen(index)}>{skillOf(skill).title}</button></li>
        ))}
      </ul>
    </Sheet>
  );
}
