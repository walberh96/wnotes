import { useDroppable } from "@dnd-kit/core";
import type { TaskState } from "../../core/markdown";
import { Card, type CardProps } from "./Card";
import { Count } from "./Count";
import { STATE_LABEL, type Entry } from "./model";
import { STATE_ICON } from "./stateMenu";
import "./board.css";

const NONE: Record<TaskState, string> = { todo: "Nothing to do", doing: "Nothing in progress", done: "Nothing done yet" };

interface Props extends Omit<CardProps, "entry"> {
  state: TaskState;
  /** How many tasks are in this state: a card only passing over is not counted. */
  count: number;
  entries: Entry[];
  /** A card is in the air: an empty column says it can land here. */
  dragging: boolean;
  /** The key of the card last touched. */
  lead: string | undefined;
  onStep(entry: Entry, dir: -1 | 1): void;
}

/** One state of the board: its name, its count, its cards; all of it is where a card can be dropped. */
export function Column({ state, count, entries, dragging, lead, ...card }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: state });
  const Icon = STATE_ICON[state];
  return (
    <section ref={setNodeRef} className={`tk-col ${isOver ? "over" : ""}`} data-state={state} aria-label={`${STATE_LABEL[state]}: ${count}`}>
      <header className="tk-col-head">
        <Icon />
        <h2>{STATE_LABEL[state]}</h2>
        <Count n={count} />
      </header>
      <ul className="tk-col-cards">
        {entries.map((entry) => (
          <Card key={entry.key} entry={entry} lead={entry.key === lead} {...card} />
        ))}
      </ul>
      {entries.length === 0 && <p className="tk-col-none">{dragging ? "Drop it here" : NONE[state]}</p>}
    </section>
  );
}
