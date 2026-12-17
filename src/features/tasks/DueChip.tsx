import { CalendarDays, CalendarPlus, Clock } from "lucide-react";
import { useCallback, useState } from "react";
import { dueBucket } from "../../core/select";
import { useStore } from "../../core/store";
import { boxOf, type Box } from "../../ui/place";
import { dueLabel, splitDue } from "./due";
import { DuePicker } from "./DuePicker";
import type { Entry } from "./model";
import "./due.css";

/** When a task is due: red once overdue, amber today. A click opens the picker to set, change or clear it. */
export function DueChip({ entry, now }: { entry: Entry; now: number }) {
  // undefined until the first click, so that a long list does not mount a picker per row
  const [anchor, setAnchor] = useState<Box | null | undefined>(undefined);
  const close = useCallback(() => setAnchor(null), []);
  const { due, state } = entry.task;
  const label = due ? dueLabel(due, now) : "";
  const Icon = !due ? CalendarPlus : splitDue(due).time ? Clock : CalendarDays;
  return (
    <>
      <button
        type="button"
        className={`tk-due ${due ? "" : "tk-due-add"} ${anchor ? "open" : ""}`}
        data-tone={due && state !== "done" ? dueBucket(due, now) : "none"}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        aria-label={due ? `Due ${label}. Change the due date` : "Set a due date"}
        data-tip={due ? undefined : "Set a due date"}
        onClick={(e) => setAnchor(boxOf(e.currentTarget))}
      >
        <Icon />
        {label && <span>{label}</span>}
      </button>
      {anchor !== undefined && (
        <DuePicker
          anchor={anchor}
          due={due}
          hue={entry.note.hue}
          onPick={(next) => useStore.getState().setDue(entry.note.id, entry.task.line, next)}
          onClose={close}
        />
      )}
    </>
  );
}
