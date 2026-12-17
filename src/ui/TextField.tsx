import type { LucideIcon } from "lucide-react";
import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import "./controls.css";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: ReactNode;
  /** Shown in place of the hint, and announced. */
  error?: string | null;
  icon?: LucideIcon;
  /** A control at the field's end. */
  right?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({ label, hint, error, icon: Icon, right, className = "", ref, ...rest }: Props) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={`field ${className}`}>
      {label && (
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
      )}
      <div className={`field-box ${error ? "bad" : ""}`}>
        {Icon && <Icon />}
        <input
          id={id}
          ref={ref}
          autoComplete="off"
          spellCheck={false}
          {...rest}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
        />
        {right}
      </div>
      {note && (
        <p id={`${id}-note`} className={`field-note ${error ? "bad" : ""}`} role={error ? "alert" : undefined}>
          {note}
        </p>
      )}
    </div>
  );
}
