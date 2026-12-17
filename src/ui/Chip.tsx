import type { ButtonHTMLAttributes } from "react";
import type { Hue } from "../core/types";
import "./controls.css";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  on?: boolean;
  /** A notebook's color, as a dot before the label. */
  hue?: Hue | null;
  count?: number;
}

export function Chip({ on, hue, count, children, className = "", ...rest }: Props) {
  return (
    <button type="button" {...rest} className={`chip ${on ? "on" : ""} ${className}`} aria-pressed={on} data-hue={hue ?? undefined}>
      {hue !== undefined && <span className="dot" data-hue={hue ?? "none"} />}
      <span className="chip-label">{children}</span>
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  );
}
