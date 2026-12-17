import { useLayoutEffect, useState, type RefObject } from "react";
import { place, type Box, type Side } from "./place";

/** Where a floating element goes once its own size is known; `null` until measured. */
export function usePlaced(ref: RefObject<HTMLElement | null>, anchor: Box, side: Side, gap?: number) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setAt(place(anchor, { w: el.offsetWidth, h: el.offsetHeight }, { w: innerWidth, h: innerHeight }, side, gap));
    fit();
    // its content may change size while it is open (a list that filters)
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, anchor, side, gap]);
  return at;
}
