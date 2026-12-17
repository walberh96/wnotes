import type { ButtonHTMLAttributes } from "react";
import type { Hue } from "../core/types";
import { Glyph } from "./Glyph";
import "./controls.css";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  on?: boolean;
  /** A notebook's color, as a dot before the label. */
  hue?: Hue | null;
  count?: number;
  /** A notebook's icon, in place of the dot. */
  icon?: string | null;
}

export function Chip({ on, hue, count, icon, children, className = "", ...rest }: Props) {
  return (
    <button type="button" {...rest} className={`chip ${on ? "on" : ""} ${className}`} aria-pressed={on} data-hue={hue ?? undefined}>
      {icon ? <Glyph name={icon} className="chip-icon" /> : hue !== undefined && <span className="dot" data-hue={hue ?? "none"} />}
      <span className="chip-label">{children}</span>
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  );
}
