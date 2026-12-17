import { LoaderCircle, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { Kbd } from "./Kbd";
import "./controls.css";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` is filled with the open vault's hue. */
  variant?: "primary" | "ghost" | "quiet" | "danger";
  size?: "md" | "sm";
  icon?: LucideIcon;
  loading?: boolean;
  /** A shortcut shown after the label. */
  keys?: string;
}

export function Button({ variant = "ghost", size = "md", icon: Icon, loading, keys, children, className = "", ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <LoaderCircle className="spin" /> : Icon ? <Icon /> : null}
      {children}
      {keys && <Kbd keys={keys} />}
    </button>
  );
}
