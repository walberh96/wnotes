import type { MouseEvent } from "react";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { clickSelection } from "./selection";

/** The note a range starts from: the last one clicked with Ctrl, Cmd or Shift. */
let anchor: Id | null = null;

/** A click on a card or a row: with Ctrl or Cmd it joins the selection, with Shift it
 *  selects the range, alone it opens the note. `order`: the notes as they are shown. */
export function noteClick(e: MouseEvent | { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }, id: Id, order: Id[]) {
  const s = useStore.getState();
  const next = clickSelection(order, s.selected, anchor, id, { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey });
  if (next === null) return s.openNote(id);
  if (!e.shiftKey) anchor = id;
  s.select(next);
}
