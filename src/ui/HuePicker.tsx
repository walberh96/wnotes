import { Ban, Check } from "lucide-react";
import { HUES, type Hue } from "../core/types";
import "./controls.css";

interface Props {
  value: Hue | null;
  onChange(hue: Hue): void;
  label: string;
  /** Offers "no color" first, for what may go without one. */
  onNone?(): void;
}

/** The eight colors a vault, a notebook or a note can carry. */
export function HuePicker({ value, onChange, label, onNone }: Props) {
  return (
    <div className="hues" role="radiogroup" aria-label={label}>
      {onNone && (
        <button type="button" role="radio" aria-checked={value === null} aria-label="No color" data-tip="No color" className="hue hue-none" onClick={onNone}>
          <Ban />
        </button>
      )}
      {HUES.map((hue) => (
        <button
          key={hue}
          type="button"
          role="radio"
          aria-checked={hue === value}
          aria-label={hue}
          data-tip={hue[0].toUpperCase() + hue.slice(1)}
          data-hue={hue}
          className="hue"
          onClick={() => onChange(hue)}
        >
          {hue === value && <Check />}
        </button>
      ))}
    </div>
  );
}
