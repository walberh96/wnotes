import { useStore } from "../../core/store";
import type { NoteInfo } from "./model";

/** The note a task lives in, with its notebook's hue (from the row or card around it); a click opens it. */
export function NoteLink({ note }: { note: NoteInfo }) {
  const title = note.title.trim() || "Untitled";
  return (
    <button type="button" className="tk-note" title={title} aria-label={`Open the note ${title}`} onClick={() => useStore.getState().openNote(note.id)}>
      <span className="dot" />
      <span className="clip">{title}</span>
    </button>
  );
}
