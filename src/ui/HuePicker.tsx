import { Check } from "lucide-react";
import { HUES, type Hue } from "../core/types";
import "./controls.css";

interface Props {
  value: Hue | null;
  onChange(hue: Hue): void;
  label: string;
}

/** The eight colors a vault, a notebook or a note can carry. */
export function HuePicker({ value, onChange, label }: Props) {
  return (
    <div className="hues" role="radiogroup" aria-label={label}>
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
