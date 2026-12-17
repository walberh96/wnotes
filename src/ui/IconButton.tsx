import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import "./controls.css";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  /** A shortcut for the tooltip. */
  keys?: string;
  side?: "top" | "right";
  active?: boolean;
  size?: "md" | "sm";
}

export function IconButton({ icon: Icon, label, keys, side, active, size = "md", className = "", ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      className={`ib ib-${size} ${active ? "on" : ""} ${className}`}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      data-tip={label}
      data-keys={keys}
      data-tip-side={side}
    >
      <Icon />
    </button>
  );
}
