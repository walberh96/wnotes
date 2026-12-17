import { CircleCheck, ListChecks, ListFilter, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Button } from "../../ui/Button";
import { spring } from "../../ui/motion";
import { setPrefs } from "./prefs";
import "./screen.css";

const SYNTAX = ["- [ ] to do", "- [/] doing", "- [x] done", "@due(2026-12-20 09:00)"];

const how = (
  <ul className="tk-syntax" aria-label="How a task is written">
    {SYNTAX.map((line) => (
      <li key={line}>
        <code>{line}</code>
      </li>
    ))}
  </ul>
);

const WHAT: Record<string, { icon: LucideIcon; title: string; text: ReactNode; more?: ReactNode }> = {
  /** The vault has no task at all. */
  vault: {
    icon: ListChecks,
    title: "No tasks yet",
    text: (
      <>
        Write <code>- [ ]</code> in any note and it shows up here.
      </>
    ),
    more: how,
  },
  /** One note's board, and the note has none. */
  note: {
    icon: ListChecks,
    title: "No tasks in this note",
    text: (
      <>
        Write <code>- [ ]</code> on a line of it and it shows up here.
      </>
    ),
    more: how,
  },
  /** The notebook or the tag asked for has none. */
  filter: {
    icon: ListFilter,
    title: "No tasks match",
    text: "No note in this notebook, or with this tag, has a task.",
    more: <Button onClick={() => setPrefs({ folder: 0, tag: 0 })}>Clear the filters</Button>,
  },
  /** Everything is done, and done tasks are hidden. */
  done: {
    icon: CircleCheck,
    title: "All done",
    text: "Every task here is checked.",
    more: <Button onClick={() => setPrefs({ done: true, doneOpen: true })}>Show done</Button>,
  },
};

/** Nothing to show: it says why, and what would put something here. */
export function Empty({ kind }: { kind: "vault" | "note" | "filter" | "done" }) {
  const { icon: Icon, title, text, more } = WHAT[kind];
  return (
    <motion.div className="tk-empty" data-kind={kind} initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring.pop}>
      <span className="tk-empty-icon">
        <Icon />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      {more}
    </motion.div>
  );
}
