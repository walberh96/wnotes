import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { reduced, spring } from "../../../ui/motion";
import "./parts.css";

/** A group lands a moment after the one above it, when its section slides in. */
const ARRIVE = { from: { opacity: 0, y: reduced ? 0 : 10 }, rest: { opacity: 1, y: 0, transition: spring.soft } };

/** A part of a section: rows under a small heading. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <motion.section className="set-group" variants={ARRIVE}>
      {title && <h4 className="eyebrow">{title}</h4>}
      {children}
    </motion.section>
  );
}

interface RowProps {
  label: string;
  /** One line that says exactly what the setting does. */
  hint?: ReactNode;
  /** The core's message when the change was refused. */
  error?: string | null;
  children: ReactNode;
}

/** One setting: its name and what it does on the left, its control on the right. Every row
 *  of every section stands on the same two columns. */
export function Row({ label, hint, error, children }: RowProps) {
  return (
    <div className="set-row">
      <div className="set-row-text">
        <span className="set-label">{label}</span>
        {hint && <p className="set-hint">{hint}</p>}
      </div>
      <div className="set-control">
        {children}
        <Said tone="bad">{error}</Said>
      </div>
    </div>
  );
}

const ICONS = { ok: CircleCheck, bad: CircleAlert, info: Info };

/** What happened, said where it happened: a result, or the core's own words for a failure. */
export function Said({ tone = "ok", children }: { tone?: "ok" | "bad" | "info"; children: ReactNode }) {
  const Icon = ICONS[tone];
  return (
    <AnimatePresence initial={false}>
      {children && (
        <motion.div
          className={`set-said ${tone}`}
          role={tone === "bad" ? "alert" : "status"}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={spring.fade}
        >
          <p>
            <Icon />
            <span>{children}</span>
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
