import type { CSSProperties } from "react";
import { Ticker } from "./Ticker";
import "./parts.css";

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  /** After the number: "px". */
  unit: string;
  /** The value as a screen reader says it: "16 pixels". */
  say(value: number): string;
  onChange(value: number): void;
}

/** A number between two ends, with the number ticking beside it. The platform's own range
 *  input, so the arrow keys, Home and End work as everywhere. (`src/ui` has none.) */
export function Slider({ label, value, min, max, unit, say, onChange }: Props) {
  return (
    <div className="set-sld">
      <input
        type="range"
        className="set-sld-input"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        aria-valuetext={say(value)}
        style={{ "--p": (value - min) / (max - min) } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="set-sld-value">
        <Ticker value={value} />
        <small>{unit}</small>
      </span>
    </div>
  );
}
