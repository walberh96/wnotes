import { useEffect } from "react";
import { useStore } from "../../core/store";
import { matchKeys } from "../../ui/keys";
import { WEEK_START } from "./hooks";
import { addMonths, moveDay } from "./month";

/** Where keys are someone else's: a field, a popover, a menu. */
const BUSY = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]';

interface Keys {
  selected: string;
  /** `focus`: take the focus to the day. */
  select(day: string, focus?: boolean): void;
  open(day: string): void;
  go(to: (month: number) => number): void;
}

/**
 * The calendar's keys, heard on the window so that the screen answers without first being
 * clicked: Mod with left or right turns the page, the arrows (and Home, End, Page Up, Page Down)
 * move the selected day, Enter opens it.
 */
export function useKeys({ selected, select, open, go }: Keys) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const target = e.target as HTMLElement;
      // not ours while a note is open over the screen, or a field or a popover has the keys
      if (e.defaultPrevented || s.active !== null || target.closest?.(BUSY)) return;
      const inGrid = !!target.closest?.(".cal-grid");
      const act = (what: () => void) => {
        e.preventDefault();
        what();
      };
      const step = (dir: -1 | 1) =>
        act(() => {
          // from inside the grid the selected day goes along, so the focus stays in the month
          if (inGrid) select(addMonths(selected, dir), true);
          else go((m) => m + dir);
        });
      if (matchKeys(e, "Mod+ArrowLeft", s.platform)) return step(-1);
      if (matchKeys(e, "Mod+ArrowRight", s.platform)) return step(1);
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      // Enter opens the day from the grid, or when nothing has the focus: on a button it is that button's
      const free = inGrid || target === document.body;
      if (e.key === "Enter") return free ? act(() => open(selected)) : undefined;
      // the arrows move the day from there and from the bar too, whose buttons have no use for
      // them; inside the panel they stay the panel's, to scroll it
      if (!free && !target.closest(".cal-bar")) return;
      const next = moveDay(selected, e.key, WEEK_START);
      if (next) act(() => select(next, true));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select, open, go]);
}
