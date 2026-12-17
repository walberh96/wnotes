import { useDraggable } from "@dnd-kit/core";
import { CornerDownRight } from "lucide-react";
import { motion } from "motion/react";
import type { KeyboardEvent } from "react";
import type { TaskState } from "../../core/markdown";
import { spring } from "../../ui/motion";
import { TaskBox } from "../../ui/TaskBox";
import { DueChip } from "./DueChip";
import { STATE_LABEL, type Entry } from "./model";
import { NoteLink } from "./NoteLink";
import { stateMenu } from "./stateMenu";
import "./words.css";
import "./board.css";

export interface CardProps {
  entry: Entry;
  now: number;
  /** Shows the note it lives in: not on one note's own board. */
  noteLink: boolean;
  onState(entry: Entry, state: TaskState): void;
}

/** What a card says: the task's box and words, the task it belongs to, when it is due, its note. */
export function CardFace({ entry, now, noteLink, onState }: CardProps) {
  const { text, state } = entry.task;
  return (
    <>
      <TaskBox state={state} label={text} onChange={(next) => onState(entry, next)} onMenu={(at) => stateMenu(at, entry, onState)} />
      <span className="tk-words">
        <span>{text}</span>
      </span>
      <div className="tk-card-foot">
        {entry.parent && (
          <span className="tk-card-parent" title={entry.parent.task.text}>
            <CornerDownRight />
            <span className="clip">{entry.parent.task.text}</span>
          </span>
        )}
        <DueChip entry={entry} now={now} />
        {noteLink && <NoteLink note={entry.note} />}
      </div>
    </>
  );
}

interface Props extends CardProps {
  /** The card last touched: when it changes column it flies over the others. */
  lead: boolean;
  /** The arrow keys on the card itself: -1 and 1 change its column. */
  onStep(entry: Entry, dir: -1 | 1): void;
}

/** A task on the board. It is dragged to another column, or moved there with the arrow keys. */
export function Card({ lead, onStep, ...face }: Props) {
  const { entry } = face;
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: entry.key, data: { entry } });
  const attrs = { className: "tk-card", "data-hue": entry.note.hue ?? "none", "data-state": entry.task.state };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // only the card's own keys: an arrow inside its date picker is not for the board
    if (e.target !== e.currentTarget || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      onStep(entry, e.key === "ArrowLeft" ? -1 : 1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const cards = [...(e.currentTarget.closest(".tk-col")?.querySelectorAll<HTMLElement>(".tk-card[tabindex]") ?? [])];
      cards[cards.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
    }
  };

  return (
    <li ref={setNodeRef} className="tk-slot" {...listeners}>
      {isDragging ? (
        // where it would land: the card's own size, drawn as an empty place
        <div {...attrs} className="tk-card tk-ghost" aria-hidden="true">
          <CardFace {...face} />
        </div>
      ) : (
        <motion.div
          {...attrs}
          layout="position"
          layoutId={entry.key}
          // the soft spring: across two columns a livelier one would overshoot the board's edge
          transition={spring.soft}
          role="group"
          tabIndex={0}
          data-key={entry.key}
          data-lead={lead || undefined}
          aria-label={`${entry.task.text}: ${STATE_LABEL[entry.task.state]}`}
          aria-roledescription="task card"
          aria-keyshortcuts="ArrowLeft ArrowRight"
          onKeyDown={onKeyDown}
          onContextMenu={(e) => {
            e.preventDefault();
            stateMenu({ x: e.clientX, y: e.clientY }, entry, face.onState);
          }}
        >
          <CardFace {...face} />
        </motion.div>
      )}
    </li>
  );
}
