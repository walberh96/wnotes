import { Ellipsis, TriangleAlert } from "lucide-react";
import type { CSSProperties } from "react";
import type { VaultEntry } from "../../core/types";
import { IconButton } from "../../ui/IconButton";
import { Orb } from "../../ui/Orb";
import { vaultMenu } from "./vaultMenu";
import "./vaults.css";

interface Props {
  vault: VaultEntry;
  picked: boolean;
  /** How far the row slides so the picked one is at its center, and how far up that one goes. */
  shift: { dx: number; dy: number };
  /** Which side of the picked one it is on: it steps away from it. 0 when none is picked. */
  side: number;
  onPick(): void;
}

const STATE: Record<VaultEntry["status"], (v: VaultEntry) => string> = {
  ok: (v) => (v.protected ? "Password" : "No password"),
  legacy: () => "From an older version of WNotes",
  damaged: () => "Damaged",
  missing: () => "Not found",
};

/** How far the others step away from the picked vault. */
const ASIDE = 64;

/** A vault in the picker: its orb, its name, and how it is kept. */
export function VaultItem({ vault, picked, shift, side, onPick }: Props) {
  const broken = vault.status === "damaged" || vault.status === "missing";
  return (
    <div
      className={`pv ${picked ? "sel" : ""}`}
      data-vault={vault.id}
      data-hue={vault.color}
      data-status={vault.status}
      data-open={vault.protected ? undefined : ""}
      style={picked ? ({ "--dx": `${shift.dx}px`, "--dy": `${shift.dy}px` } as CSSProperties) : side ? ({ "--dx": `${shift.dx + side * ASIDE}px` } as CSSProperties) : undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        vaultMenu({ x: e.clientX, y: e.clientY }, vault);
      }}
    >
      <button type="button" className="pv-open" onClick={onPick} aria-label={`${vault.name}: ${STATE[vault.status](vault)}`} aria-pressed={picked}>
        <span className="pv-float">
          <Orb hue={vault.color} icon={vault.icon} locked={vault.protected && !broken} />
          {broken && (
            <span className="pv-warn">
              <TriangleAlert />
            </span>
          )}
        </span>
        <b className="pv-name" title={vault.name}>
          {vault.name}
        </b>
        <small>{STATE[vault.status](vault)}</small>
      </button>
      <IconButton className="pv-more" icon={Ellipsis} label={`${vault.name}: options`} size="sm" onClick={(e) => vaultMenu(e.currentTarget, vault)} />
    </div>
  );
}
