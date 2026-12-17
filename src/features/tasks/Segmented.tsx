import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useId } from "react";
import { spring } from "../../ui/motion";
import "./screen.css";

interface Props<T extends string> {
  /** What is being chosen, for screen readers. */
  label: string;
  value: T;
  options: { value: T; label: string; icon: LucideIcon }[];
  onChange(value: T): void;
}

/** A choice between a few named things; the marker slides to the one in force. */
export function Segmented<T extends string>({ label, value, options, onChange }: Props<T>) {
  const id = useId();
  return (
    <div className="tk-seg" role="group" aria-label={label}>
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <button key={v} type="button" className="tk-seg-item" aria-pressed={v === value} onClick={() => onChange(v)}>
          {v === value && <motion.span layoutId={id} className="tk-seg-on" transition={spring.snap} />}
          <Icon />
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}
