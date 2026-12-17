import { ArrowRight, LoaderCircle, Lock } from "lucide-react";
import { motion } from "motion/react";
import type { Ref } from "react";
import { spring } from "../../ui/motion";
import "./vaults.css";

interface Props {
  value: string;
  onChange(value: string): void;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/** How many dots the field draws: a longer password is still typed, the row just stops growing. */
const DOTS = 16;

/** The unlock's field: what is typed shows as dots that pop in, in the vault's hue. */
export function PasswordField({ value, onChange, label, busy, disabled, ref }: Props) {
  const dots = Math.min([...value].length, DOTS);
  return (
    <label className="pwf">
      <Lock />
      <span className="pwd" aria-hidden="true">
        {dots === 0 && <span className="pwd-hint">Password</span>}
        {Array.from({ length: dots }, (_, i) => (
          <motion.i key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.pop} />
        ))}
        <i className="pwd-caret" />
      </span>
      <input
        ref={ref}
        type="password"
        className="pw-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        autoComplete="off"
        autoFocus
        disabled={disabled || busy}
      />
      <button type="submit" className="pw-go" aria-label="Unlock" disabled={disabled || busy || !value}>
        {busy ? <LoaderCircle className="spin" /> : <ArrowRight />}
      </button>
    </label>
  );
}
