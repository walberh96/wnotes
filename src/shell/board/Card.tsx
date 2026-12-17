import { Check, Pin } from "lucide-react";
import { memo, type KeyboardEvent, type MouseEvent } from "react";
import { parsed, progressOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Hue, Note } from "../../core/types";
import { Button } from "../../ui/Button";
import { Glyph } from "../../ui/Glyph";
import { ProgressRing } from "../../ui/ProgressRing";
import { togglePin } from "../actions";
import { useUi } from "../ui";
import { whenShort } from "../when";
import { leadOf, openingOf } from "./lead";
import { noteMenu } from "./noteMenu";
import "./board.css";

interface Props {
  note: Note;
  hue: Hue | null;
  /** Its notebook's name, or none. */
  notebook: string | null;
  selected: boolean;
  /** A pinned card over two columns: words and tasks side by side. */
  wide: boolean;
  onClick(e: MouseEvent, id: string): void;
}

const TASKS = 3;
const TAGS = 2;

/** A note on the board, in its notebook's hue. */
export const Card = memo(function Card({ note, hue, notebook, selected, wide, onClick }: Props) {
  const p = parsed(note);
  const { done, total } = progressOf(p.tasks);
  const lead = leadOf(note);
  const title = note.title.trim();
  const trashed = note.deleted !== null;
  // its note is open: the sheet is the card now
  const gone = useUi((s) => s.sheetNote === note.id);

  const tasks = total > 0 && (
    <ul className="card-tasks">
      {p.tasks.slice(0, TASKS).map((t) => (
        <li key={t.line} className={t.state === "done" ? "done" : ""}>
          <i className="box" data-state={t.state}>
            <Check />
          </i>
          <span className="clip" title={t.text}>
            {t.text}
          </span>
        </li>
      ))}
    </ul>
  );
  const words = lead && <p>{lead}</p>;
  const heading = (
    <h3 className={title ? "" : "untitled"} title={title || undefined}>
      <Glyph name={note.icon} className="glyph" />
      {title || "Untitled"}
    </h3>
  );

  const key = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      useStore.getState().openNote(note.id);
    }
  };

  return (
    <article
      className={`card ${note.pinned ? "pinned" : ""} ${wide ? "wide" : ""} ${selected ? "selected" : ""} ${gone ? "gone" : ""}`}
      data-note={note.id}
      data-hue={hue ?? "none"}
      tabIndex={0}
      role="button"
      aria-label={title || "Untitled"}
      onClick={(e) => onClick(e, note.id)}
      onKeyDown={key}
      onContextMenu={(e) => {
        e.preventDefault();
        noteMenu({ x: e.clientX, y: e.clientY }, note.id);
      }}
    >
      <div className="card-nb">
        <i className="dot" />
        <span className="clip" title={notebook ?? undefined}>
          {notebook ?? "No notebook"}
        </span>
        {!trashed && (
          <button
            type="button"
            className={`card-pin ${note.pinned ? "on" : ""}`}
            aria-label={note.pinned ? "Unpin" : "Pin"}
            aria-pressed={note.pinned}
            data-tip={note.pinned ? "Unpin" : "Pin"}
            onClick={(e) => {
              e.stopPropagation();
              togglePin([note.id]);
            }}
          >
            <Pin />
          </button>
        )}
      </div>
      {wide && tasks ? (
        <div className="card-grid">
          <div>
            {heading}
            {words}
          </div>
          {tasks}
        </div>
      ) : (
        <>
          {heading}
          {tasks && !openingOf(note) ? tasks : words}
        </>
      )}
      <div className="card-foot">
        {p.tags.slice(0, TAGS).map((t) => (
          <span key={t} className="tag">
            #{t}
          </span>
        ))}
        {p.tags.length > TAGS && <span className="tag">+{p.tags.length - TAGS}</span>}
        <time dateTime={new Date(note.updated).toISOString()}>{whenShort(note.updated)}</time>
        {total > 0 && <ProgressRing done={done} total={total} />}
      </div>
      {trashed && (
        <div className="card-actions">
          <Button
            size="sm"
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
        </div>
      )}
      {selected && (
        <span className="card-check" aria-hidden="true">
          <Check />
        </span>
      )}
    </article>
  );
});
