import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { boxOf, type Box } from "../../ui/place";

/** A button that opens a popover at itself, and closes it when pressed again. The popover
 *  closes itself on any press outside it, its own button included: so the press is heard
 *  first, and the click that follows a press on an open popover does not open it anew. */
export function useAnchor() {
  const [anchor, setAnchor] = useState<Box | null>(null);
  const open = useRef(false);
  const wasOpen = useRef(false);
  const close = useCallback(() => setAnchor(null), []);

  useEffect(() => {
    open.current = anchor !== null;
  }, [anchor]);
  useEffect(() => {
    // on the window, in the capture phase: before the popover's own listener on the document
    const down = () => {
      wasOpen.current = open.current;
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);

  const button = {
    "aria-haspopup": "dialog" as const,
    "aria-expanded": anchor !== null,
    onClick: (e: MouseEvent<HTMLElement>) => {
      // a click made with the keyboard had no press: it always opens
      setAnchor(wasOpen.current && e.detail > 0 ? null : boxOf(e.currentTarget));
      wasOpen.current = false;
    },
  };
  return { anchor, close, button };
}
