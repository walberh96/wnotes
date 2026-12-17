import type { KeyboardEvent } from "react";
import "./parts.css";

interface Option<T extends string> {
  value: T;
  label: string;
  /** Under the label: how much it is, or why it cannot be picked. */
  detail?: string;
  disabled?: boolean;
}

interface Props<T extends string> {
  /** What is being chosen, for screen readers. */
  label: string;
  value: T;
  options: Option<T>[];
  onChange(value: T): void;
}

/** One of a few things, each with a line that says what it is: a column of radios. */
export function Choices<T extends string>({ label, value, options, onChange }: Props<T>) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = options.findIndex((o) => o.value === value);
    // the next one that can be picked, around the ends
    for (let n = 1; n <= options.length; n++) {
      const next = (at + step * n + options.length * n) % options.length;
      if (options[next].disabled) continue;
      onChange(options[next].value);
      e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
      return;
    }
  };

  return (
    <div className="set-chs set-wide" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          disabled={o.disabled}
          className="set-chs-item"
          onClick={() => onChange(o.value)}
        >
          <span className="set-chs-mark" aria-hidden="true" />
          <span className="set-chs-text">
            <b>{o.label}</b>
            {o.detail && <small>{o.detail}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}
