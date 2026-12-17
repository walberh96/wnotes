import { useEffect } from "react";
import { useStore } from "./store";

const STORAGE_KEY = "wnotes.autolock.minutes";
const DEFAULT_MINUTES = 15;

export function autoLockMinutes(): number {
  const raw = localStorage.getItem(STORAGE_KEY);
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MINUTES;
}

/** Closes a password-protected vault after a stretch of inactivity, saving
 *  first. An unprotected vault has nothing to lock, so it never runs there. */
export function useAutoLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ms = autoLockMinutes() * 60_000;
    let timer: number;

    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // A failed save keeps the vault open; the error banner explains why.
        useStore.getState().closeVault().catch(() => {});
      }, ms);
    };

    const events = ["mousemove", "keydown", "mousedown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();

    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [active]);
}
