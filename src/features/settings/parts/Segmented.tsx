import type { CSSProperties, KeyboardEvent } from "react";
import "./parts.css";

interface Props<T extends string | number> {
  /** What is being chosen, for screen readers. */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
  disabled?: boolean;
}

/** A choice between a few named things: the marker springs to the one in force, and the
 *  arrow keys choose, as in any group of radios. (`src/ui` has none.) */
export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: Props<T>) {
  const at = options.findIndex((o) => o.value === value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step || disabled) return;
    e.preventDefault();
    const next = (Math.max(at, 0) + step + options.length) % options.length;
    onChange(options[next].value);
    e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  };

  return (
    <div
      className="set-seg"
      role="radiogroup"
      aria-label={label}
      data-none={at < 0 || undefined}
      style={{ "--n": options.length, "--i": Math.max(at, 0) } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <span className="set-seg-on" aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={i === at}
          tabIndex={i === Math.max(at, 0) ? 0 : -1}
          disabled={disabled}
          className="set-seg-item"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
