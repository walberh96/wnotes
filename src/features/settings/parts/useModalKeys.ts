import { useEffect, type KeyboardEvent, type RefObject } from "react";

/** What Tab stops at: a radio or a tab that is not the chosen one is reached with the arrows. */
const TABBABLE = ':is(button, input, textarea, select, a[href], [tabindex]):not(:disabled):not([tabindex="-1"])';

/** The keys of a surface that holds the focus: Esc closes it, Tab stays inside it, and no key
 *  pressed in it reaches the window's own shortcuts. `present`: false once it is leaving. */
export function useModalKeys(inside: RefObject<HTMLElement | null>, onClose: () => void, present: boolean) {
  // A busy button is disabled, and a disabled button cannot keep the focus: it falls to the
  // page, where a key reaches no one. The next key brings it back to where it was.
  useEffect(() => {
    const surface = inside.current;
    if (!present || !surface) return;
    let last: HTMLElement | null = null;
    const seen = (e: FocusEvent) => {
      last = e.target as HTMLElement;
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (document.activeElement !== document.body) return;
      const scrims = document.querySelectorAll(".dialog-scrim:not([data-leaving])");
      const top = scrims[scrims.length - 1];
      if (!top?.contains(surface)) {
        // a dialog over this surface lost the focus the same way: it gets it back
        top?.querySelector<HTMLElement>('[role="dialog"]')?.focus();
        return;
      }
      (last?.isConnected && !last.matches(":disabled") ? last : surface).focus();
      // this Tab is spent on getting the focus back: the engine's own would walk on from the page
      if (e.key === "Tab") e.preventDefault();
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    surface.addEventListener("focusin", seen);
    document.addEventListener("keydown", key, true);
    return () => {
      surface.removeEventListener("focusin", seen);
      document.removeEventListener("keydown", key, true);
    };
  }, [inside, onClose, present]);

  return (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
    if (e.key !== "Tab" || !inside.current) return;
    // Tab is walked here, not left to the engine: WebKit by default skips every button, and
    // would step from a field straight out of the surface
    e.preventDefault();
    const stops = [...inside.current.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.getClientRects().length > 0);
    if (!stops.length) return;
    const now = document.activeElement ?? inside.current;
    const is = (el: HTMLElement, where: number) => (now.compareDocumentPosition(el) & where) !== 0;
    const next = e.shiftKey
      ? (stops.reverse().find((el) => is(el, Node.DOCUMENT_POSITION_PRECEDING) && !el.contains(now)) ?? stops[0])
      : (stops.find((el) => is(el, Node.DOCUMENT_POSITION_FOLLOWING)) ?? stops[0]);
    next.focus();
  };
}

/** The same loss inside a dialog's own work: once it is no longer busy, the focus is on the
 *  field that was refused, or at least back in the dialog, so Esc still closes it. */
export function useFocusKept(near: RefObject<HTMLElement | null>, error: unknown, busy: boolean) {
  useEffect(() => {
    const el = near.current;
    if (!el || busy) return;
    const refused = error ? el.querySelector<HTMLInputElement>('[aria-invalid="true"]') : null;
    if (refused) {
      refused.focus();
      refused.select();
    } else if (document.activeElement === document.body) el.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, [near, error, busy]);
}
