import { motion } from "motion/react";
import type { CSSProperties, ReactNode, Ref } from "react";
import type { TaskState } from "../../core/markdown";
import { spring } from "../../ui/motion";
import { TaskBox } from "../../ui/TaskBox";
import { DueChip } from "./DueChip";
import type { Entry } from "./model";
import { NoteLink } from "./NoteLink";
import { stateMenu } from "./stateMenu";
import "./words.css";
import "./list.css";

interface Props {
  entry: Entry;
  now: number;
  /** How far in it is drawn. */
  depth?: number;
  /** Shows the note it lives in: not under a note's own heading. */
  noteLink?: boolean;
  /** A handle to reorder it by, before the box. */
  grip?: ReactNode;
  /** The row last touched: when it changes place it passes over the others. */
  lead?: boolean;
  /** It is being carried by a drag: it stays with what carries it instead of sliding after it. */
  carried?: boolean;
  onState(entry: Entry, state: TaskState): void;
  ref?: Ref<HTMLDivElement>;
}

/** One task as a line of the list: its box, its words, when it is due, where it lives. */
export function TaskRow({ entry, now, depth = 0, noteLink, grip, lead, carried, onState, ref }: Props) {
  const { text, state } = entry.task;
  return (
    <motion.div
      ref={ref}
      layout="position"
      // while carried its place is not measured; when the drag ends it is, and it slides home
      layoutDependency={carried ? "carried" : undefined}
      className="tk-row"
      data-hue={entry.note.hue ?? "none"}
      data-state={state}
      data-key={entry.key}
      data-lead={lead || undefined}
      style={{ "--depth": depth } as CSSProperties}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: spring.fade }}
      transition={spring.snap}
      onContextMenu={(e) => {
        e.preventDefault();
        stateMenu({ x: e.clientX, y: e.clientY }, entry, onState);
      }}
    >
      {grip}
      <TaskBox state={state} label={text} onChange={(next) => onState(entry, next)} onMenu={(at) => stateMenu(at, entry, onState)} />
      <span className="tk-words">
        <span>{text}</span>
      </span>
      <DueChip entry={entry} now={now} />
      {noteLink && <NoteLink note={entry.note} />}
    </motion.div>
  );
}
