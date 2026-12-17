import { Lock } from "lucide-react";
import type { Hue } from "../core/types";
import { VAULT_ICONS } from "./icons";
import "./controls.css";

interface Props {
  hue: Hue;
  icon?: string | null;
  /** A small lock at its corner: the vault has a password. */
  locked?: boolean;
  className?: string;
}

/** A vault: a lit sphere in its hue. Its size is its container's (`--orb`). */
export function Orb({ hue, icon, locked, className = "" }: Props) {
  const Icon = icon ? VAULT_ICONS[icon] : undefined;
  return (
    <span className={`orb ${className}`} data-hue={hue}>
      {Icon && <Icon className="orb-icon" />}
      {locked && (
        <span className="orb-lock">
          <Lock />
        </span>
      )}
    </span>
  );
}
