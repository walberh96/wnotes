import { Ban } from "lucide-react";
import { VAULT_ICONS } from "./icons";
import "./controls.css";

interface Props {
  value: string | null;
  onChange(icon: string | null): void;
  label: string;
}

/** The icons a vault can carry, and none. */
export function IconPicker({ value, onChange, label }: Props) {
  return (
    <div className="icons" role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={value === null} aria-label="No icon" data-tip="No icon" className="icon-choice" onClick={() => onChange(null)}>
        <Ban />
      </button>
      {Object.entries(VAULT_ICONS).map(([name, Icon]) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={value === name}
          aria-label={name}
          className="icon-choice"
          onClick={() => onChange(name)}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}
