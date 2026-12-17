import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { Hue } from "../../core/types";
import "./popover.css";

interface Props {
  checked: boolean;
  /** A note's or a notebook's color, as a dot; leave it out for the choice of nothing, which gets a hollow one. */
  hue?: Hue | null;
  /** How deep a notebook lies under its parents. */
  depth?: number;
  onPick(): void;
  children: ReactNode;
}

/** One of several choices of which one is in force. */
export function Choice({ checked, hue, depth = 0, onPick, children }: Props) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="cal-choice" style={{ "--depth": depth } as CSSProperties} onClick={onPick}>
      <i className="dot" data-hue={hue === undefined ? undefined : (hue ?? "none")} data-hollow={hue === undefined || undefined} />
      <span className="clip">{children}</span>
      {checked && <Check />}
    </button>
  );
}
