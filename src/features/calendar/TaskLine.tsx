import type { TaskState } from "../../core/markdown";
import { useStore } from "../../core/store";
import { TaskBox } from "../../ui/TaskBox";
import { toneOf, type DayTask } from "./holds";
import "./panel.css";

/** One task due on the selected day: its box, checkable in place, its words, its hour, and
 *  the note it is a line of, which a click opens. */
export function TaskLine({ item, now }: { item: DayTask; now: number }) {
  const { note, task, hue } = item;
  const tone = toneOf(task, now);
  const time = task.due!.slice(11);
  const title = note.title.trim() || "Untitled";
  const set = (state: TaskState) => useStore.getState().setTask(note.id, task.line, state);
  return (
    <li className="cal-task" data-hue={hue ?? "none"} data-state={task.state} data-tone={tone}>
      <TaskBox state={task.state} label={task.text} onChange={set} />
      <span className="cal-task-words">
        <span>{task.text}</span>
      </span>
      {(time || tone === "overdue") && <span className="cal-task-when">{time || "Overdue"}</span>}
      <button type="button" className="cal-task-note" title={title} aria-label={`Open the note ${title}`} onClick={() => useStore.getState().openNote(note.id)}>
        <i className="dot" />
        <span className="clip">{title}</span>
      </button>
    </li>
  );
}
