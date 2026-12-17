import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { spring } from "../../ui/motion";
import { useKeysOf } from "../commands";
import "./frame.css";

interface Props {
  icon: LucideIcon;
  label: string;
  /** The command whose shortcut the tooltip shows. */
  command?: string;
  /** It is the screen in front: the vault's marker sits beside it. */
  current?: boolean;
  /** It is switched on (a panel that is open). */
  pressed?: boolean;
  onClick(): void;
}

export function DockButton({ icon: Icon, label, command, current, pressed, onClick }: Props) {
  const keys = useKeysOf(command ?? "");
  return (
    <button
      type="button"
      className={`db ${current || pressed ? "on" : ""}`}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      data-tip={label}
      data-keys={keys}
      data-tip-side="right"
      onClick={onClick}
    >
      {current && <motion.span layoutId="dock-marker" className="db-marker" transition={spring.snap} />}
      <Icon />
    </button>
  );
}
