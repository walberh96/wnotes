import { useState, type KeyboardEvent } from "react";
import type { TaskState } from "../../core/markdown";
import { reduced } from "../../ui/motion";
import { nextState, STATE_LABEL } from "./model";
import "./CheckBox.css";

interface Props {
  state: TaskState;
  /** The task's words, for screen readers. */
  label: string;
  onChange(next: TaskState): void;
  /** A right click asks for the menu of the three states. */
  onMenu(at: Element): void;
}

/** A task's box, in its notebook's hue: a click toggles to do and done, with Shift it sets doing. */
export function CheckBox({ state, label, onChange, onMenu }: Props) {
  // sparks fly only on the check itself, never when a done task is merely drawn
  const [burst, setBurst] = useState(false);
  const set = (shift: boolean) => {
    const next = nextState(state, shift);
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
      aria-label={`${label}: ${STATE_LABEL[state]}`}
      className="tk-box"
      data-state={state}
      data-tip={state === "done" ? "Mark as to do" : state === "doing" ? "Mark as done" : "Mark as done · Shift+click for doing"}
      onClick={(e) => set(e.shiftKey)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e.currentTarget);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" pathLength={1} />
      </svg>
      {burst && <i className="tk-sparks" onAnimationEnd={() => setBurst(false)} />}
    </button>
  );
}
