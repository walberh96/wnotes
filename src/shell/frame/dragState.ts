/** What is being dragged across the workspace, and the notebook it is over. */
import { create } from "zustand";
import type { Id } from "../../core/types";
import type { Zone } from "./folderDrop";

interface DragState {
  drag: { kind: "note" | "folder"; id: Id; label: string; count: number } | null;
  /** The notebook under the pointer, or `"root"` for the tree's end. */
  over: Id | null;
  /** Where on it a dragged notebook would land. */
  zone: Zone;
}

export const useDrag = create<DragState>(() => ({ drag: null, over: null, zone: "inside" }));
