import { Circle, CircleCheck, CircleDot, FileText } from "lucide-react";
import type { TaskState } from "../../core/markdown";
import { useStore } from "../../core/store";
import { openMenu } from "../../ui/menuState";
import { STATE_LABEL, STATES, type Entry } from "./model";

export const STATE_ICON = { todo: Circle, doing: CircleDot, done: CircleCheck };

/** The small menu of a task: its three states, and the way to its note. */
export function stateMenu(at: Element | { x: number; y: number }, entry: Entry, onState: (entry: Entry, state: TaskState) => void) {
  openMenu(
    at,
    [
      ...STATES.map((state) => ({
        label: STATE_LABEL[state],
        icon: STATE_ICON[state],
        checked: entry.task.state === state,
        run: () => onState(entry, state),
      })),
      { separator: true as const },
      { label: "Open note", icon: FileText, run: () => useStore.getState().openNote(entry.note.id) },
    ],
    "Task",
  );
}
