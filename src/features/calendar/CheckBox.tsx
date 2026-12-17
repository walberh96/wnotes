import { Circle, CircleCheck, CircleDot } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import type { TaskState } from "../../core/markdown";
import { openMenu } from "../../ui/menuState";
import { reduced } from "../../ui/motion";
import "./check.css";

const STATES: { state: TaskState; label: string; icon: typeof Circle }[] = [
  { state: "todo", label: "To do", icon: Circle },
  { state: "doing", label: "Doing", icon: CircleDot },
  { state: "done", label: "Done", icon: CircleCheck },
];

interface Props {
  state: TaskState;
  /** The task's words, for a screen reader. */
  label: string;
  onChange(next: TaskState): void;
}

/**
 * A task's box in its notebook's hue, with the gestures of the Tasks screen's box: a click
 * toggles to do and done, with Shift it sets doing, a right click offers the three states.
 * It fills with the hue, the check draws, sparks fly on the check itself.
 */
export function CheckBox({ state, label, onChange }: Props) {
  // sparks only when it is checked here, never when a done task is merely drawn
  const [burst, setBurst] = useState(false);
  const set = (shift: boolean) => {
    const next: TaskState = shift ? (state === "doing" ? "todo" : "doing") : state === "done" ? "todo" : "done";
    setBurst(next === "done" && !reduced);
    onChange(next);
  };
  // the keys are read here so that Shift counts in every engine; the click stays for the pointer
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
      className="cal-box"
      data-state={state}
      data-tip={state === "done" ? "Mark as to do" : "Mark as done"}
      onClick={(e) => set(e.shiftKey)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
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
      {burst && <i className="cal-sparks" onAnimationEnd={() => setBurst(false)} />}
    </button>
  );
}
