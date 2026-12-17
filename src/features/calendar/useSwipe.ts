import { useEffect, type RefObject } from "react";
import { still, swipe } from "./swipe";

/** A horizontal swipe on the trackpad over `area` turns the page: `turn(1)` to the next month. */
export function useSwipe(area: RefObject<HTMLElement | null>, turn: (step: -1 | 1) => void) {
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let state = still;
    const onWheel = (e: WheelEvent) => {
      const { next, step } = swipe(state, e.deltaX, e.deltaY, e.timeStamp);
      state = next;
      // the swipe is ours: the window must not take it for going back
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.preventDefault();
      if (step) turn(step);
    };
    // not passive: React's own wheel listener could not stop the window
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [area, turn]);
}
