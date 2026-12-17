import { useEffect, useRef, useState, type RefObject } from "react";

/** Remembers what had the focus when a floating surface was made, and gives it back when the
 *  surface goes, unless the person already put the focus somewhere else. `present`: false
 *  once it has started to leave. `opener`: the control to give it back to, when it is known. */
export function useFocusBack(inside: RefObject<HTMLElement | null>, present = true, opener?: HTMLElement | null) {
  // read while rendering: before anything inside takes the focus for itself
  const [back] = useState(() => opener ?? (document.activeElement as HTMLElement | null));
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!present) return;
    // React's strict mode runs an effect, undoes it and runs it again: that is not a leaving
    clearTimeout(leaving.current);
    const el = inside.current;
    return () => {
      leaving.current = setTimeout(() => {
        const now = document.activeElement;
        if (!now || now === document.body || el?.contains(now)) back?.focus?.({ preventScroll: true });
      });
    };
  }, [present, inside, back]);
}
