import { Check, Pin } from "lucide-react";
import { memo, type MouseEvent } from "react";
import { parsed, progressOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Hue, Note } from "../../core/types";
import { Button } from "../../ui/Button";
import { Glyph } from "../../ui/Glyph";
import { ProgressRing } from "../../ui/ProgressRing";
import { useUi } from "../ui";
import { whenShort } from "../when";
import { leadOf } from "./lead";
import { noteMenu } from "./noteMenu";
import "./board.css";

interface Props {
  note: Note;
  hue: Hue | null;
  notebook: string | null;
  selected: boolean;
  onClick(e: MouseEvent, id: string): void;
}

/** A note as one dense line: for when there are many. */
export const Row = memo(function Row({ note, hue, notebook, selected, onClick }: Props) {
  const { done, total } = progressOf(parsed(note).tasks);
  const title = note.title.trim();
  const lead = leadOf(note);
  const trashed = note.deleted !== null;
  const gone = useUi((s) => s.sheetNote === note.id);
  return (
    <div
      className={`row ${selected ? "selected" : ""} ${gone ? "gone" : ""}`}
      data-drag={`note:${note.id}`}
      data-order={note.id}
      data-note={note.id}
      data-hue={hue ?? "none"}
      role="button"
      tabIndex={0}
      aria-label={title || "Untitled"}
      onClick={(e) => onClick(e, note.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          useStore.getState().openNote(note.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        noteMenu({ x: e.clientX, y: e.clientY }, note.id);
      }}
    >
      <span className="row-mark">{selected ? <Check /> : <i className="dot" />}</span>
      <span className="row-main">
        <span className={`row-title clip ${title ? "" : "untitled"}`} title={title || undefined}>
          <Glyph name={note.icon} className="glyph" />
          {title || "Untitled"}
        </span>
        {note.pinned && <Pin className="row-pin" aria-label="Pinned" />}
      </span>
      <span className="row-lead clip" title={lead || undefined}>
        {lead}
      </span>
      <span className="row-nb clip" title={notebook ?? undefined}>
        {notebook ?? ""}
      </span>
      <span className="row-progress">{total > 0 && <ProgressRing done={done} total={total} />}</span>
      {trashed ? (
        <span className="row-actions">
          <Button
            size="sm"
            variant="quiet"
            onClick={(e) => {
              e.stopPropagation();
              useStore.getState().restoreNotes([note.id]);
            }}
          >
            Restore
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={(e) => {
              e.stopPropagation();
              useStore.getState().purgeNotes([note.id]);
            }}
          >
            Delete forever
          </Button>
        </span>
      ) : (
        <time className="row-when" dateTime={new Date(note.updated).toISOString()}>
          {whenShort(note.updated)}
        </time>
      )}
    </div>
  );
});
