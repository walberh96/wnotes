import { X } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { useFolders } from "../../core/hooks";
import { hueOf, parsed, progressOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { IconButton } from "../../ui/IconButton";
import { whenLong } from "../when";
import { EditorSlot } from "./EditorSlot";
import { editors } from "./editors";
import { TitleField } from "./TitleField";
import "./note.css";

const FACES = { sans: "var(--f-ui)", serif: "var(--f-serif)", mono: "var(--f-mono)" };

interface Props {
  id: Id;
  /** `split`: the note beside the one in front, with its own way to close. */
  side: "main" | "split";
  onSelection?(sel: { words: number; chars: number } | null): void;
}

/** One note in the sheet: its title, its meta line and its editor. */
export function NotePane({ id, side, onSelection }: Props) {
  const note = useStore((s) => s.notes[id]);
  const folders = useFolders();
  const font = useStore((s) => s.app.editorFont);
  const size = useStore((s) => s.app.editorSize);
  const width = useStore((s) => s.app.editorWidth);
  // a note just made starts at its title; any other at its text
  const [fresh] = useState(() => !note?.title && !note?.body);

  useEffect(() => {
    if (side === "main" && !fresh) editors.get(id)?.current?.focus();
  }, [id, side, fresh]);

  if (!note) return <section className="pane" />;
  const { stats, tasks } = parsed(note);
  const { done, total } = progressOf(tasks);
  const hue = hueOf(note, folders);
  // the title sits on the editor's own text column: same face, size and width
  const column = { "--editor-font": FACES[font], "--editor-size": `${size}px`, "--editor-width": `${width}ch` } as CSSProperties;

  return (
    <section className="pane" data-hue={hue ?? "none"} data-side={side} style={column} aria-label={note.title || "Untitled"}>
      {side === "split" && (
        <IconButton className="pane-close" icon={X} label="Close this side" size="sm" onClick={() => useStore.getState().closeNote(id)} />
      )}
      <div className="pane-head">
        <TitleField key={id} note={note} autoFocus={side === "main" && fresh} />
        <p className="meta">
          {note.deleted !== null ? "In the trash · " : ""}
          Edited {whenLong(note.updated)}
          <i>·</i>
          {stats.words === 1 ? "1 word" : `${stats.words} words`}
          {stats.minutes > 0 && (
            <>
              <i>·</i>
              {stats.minutes} min read
            </>
          )}
          {total > 0 && (
            <>
              <i>·</i>
              {done} of {total} tasks
            </>
          )}
        </p>
      </div>
      <div className="pane-editor">
        <EditorSlot id={id} onSelection={onSelection} />
      </div>
    </section>
  );
}
