import type { Id } from "../../core/types";
import { Board } from "./Board";
import { Empty } from "./Empty";
import { useHeld, useNoteEntries, useNow } from "./hooks";

/** One note's tasks as the board's three columns, for the note's own sheet. */
export function TaskBoard({ noteId }: { noteId: Id }) {
  const entries = useNoteEntries(noteId);
  const now = useNow();
  const { place, change } = useHeld();
  if (!entries.length) return <Empty kind="note" />;
  return <Board entries={entries} now={now} place={place} noteLinks={false} onState={change} />;
}
