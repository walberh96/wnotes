import type { ReactNode } from "react";
import "./controls.css";

interface Props {
  checked: boolean;
  onChange(checked: boolean): void;
  children: ReactNode;
  disabled?: boolean;
}

/** A switch with its label; the whole line is the control. */
export function Toggle({ checked, onChange, children, disabled }: Props) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="toggle" onClick={() => onChange(!checked)}>
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      <span className="toggle-label">{children}</span>
    </button>
  );
}
