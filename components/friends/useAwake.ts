import { useEffect } from "react";

/** Не даёт телефону погаснуть, пока идёт партия: с погасшим экраном связь пропадает, а часы идут. */
export function useAwake(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const hold = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (gone) await lock.release();
      } catch {
        // Телефон бережёт заряд или страница уже скрыта.
      }
    };
    void hold();
    // Скрытая страница теряет запрет, поэтому просим его снова.
    document.addEventListener("visibilitychange", hold);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
