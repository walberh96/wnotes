import { Circle, CircleCheck, CircleDot } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import type { TaskState } from "../core/markdown";
import { openMenu } from "./menuState";
import { reduced } from "./motion";
import "./taskbox.css";

const STATES: { state: TaskState; label: string; icon: typeof Circle }[] = [
  { state: "todo", label: "To do", icon: Circle },
  { state: "doing", label: "Doing", icon: CircleDot },
  { state: "done", label: "Done", icon: CircleCheck },
];

/** What a click makes of a task: to do and done; with Shift, doing and back. */
export const nextTaskState = (state: TaskState, shift: boolean): TaskState =>
  shift ? (state === "doing" ? "todo" : "doing") : state === "done" ? "todo" : "done";

interface Props {
  state: TaskState;
  /** The task's words, for screen readers. */
  label: string;
  onChange(next: TaskState): void;
  /** A right click asks for a menu of the owner's; without it, the menu of the three states. */
  onMenu?(at: Element): void;
}

/**
 * A task's box, in its notebook's hue, one for every screen that ticks tasks: a click toggles
 * to do and done, with Shift it sets doing, a right click offers the three states. It fills
 * with the hue, the check draws, and sparks fly on the check itself.
 */
export function TaskBox({ state, label, onChange, onMenu }: Props) {
  // sparks fly only on the check itself, never when a done task is merely drawn
  const [burst, setBurst] = useState(false);
  const set = (shift: boolean) => {
    const next = nextTaskState(state, shift);
    setBurst(next === "done" && !reduced);
    onChange(next);
  };
  // the keys are handled here so that Shift counts in every engine; the click stays for the pointer
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!e.repeat) set(e.shiftKey);
  };
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "done" ? true : state === "doing" ? "mixed" : false}
      aria-label={`${label}: ${STATES.find((s) => s.state === state)!.label}`}
      className="task-box"
      data-state={state}
      data-tip={state === "done" ? "Mark as to do" : state === "doing" ? "Mark as done" : "Mark as done · Shift+click for doing"}
      onClick={(e) => set(e.shiftKey)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onMenu) return onMenu(e.currentTarget);
        openMenu(
          e.currentTarget,
          STATES.map((s) => ({ label: s.label, icon: s.icon, checked: s.state === state, run: () => onChange(s.state) })),
          "Task",
        );
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" pathLength={1} />
      </svg>
      {burst && <i className="task-sparks" onAnimationEnd={() => setBurst(false)} />}
    </button>
  );
}
