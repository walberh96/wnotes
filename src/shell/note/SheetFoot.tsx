import { Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import "./note.css";

interface Props {
  id: Id;
  selection: { words: number; chars: number } | null;
}

/** The sheet's last line: whether what was typed is saved, quietly; and the selection's size. */
export function SheetFoot({ id, selection }: Props) {
  const save = useStore((s) => s.save);
  const trashed = useStore((s) => s.notes[id]?.deleted != null);
  return (
    <footer className="sheet-foot">
      <span className={`save save-${save}`} role="status">
        {save === "idle" ? (
          <>
            <Check />
            Saved
          </>
        ) : save === "error" ? (
          <>
            <TriangleAlert />
            Not saved
          </>
        ) : (
          <>
            <LoaderCircle className="spin" />
            Saving…
          </>
        )}
      </span>
      {trashed && (
        <span>
          This note is in the trash: it can be read, not changed.{" "}
          <button type="button" className="linkbtn" onClick={() => useStore.getState().restoreNotes([id])}>
            Restore it
          </button>
        </span>
      )}
      <span className="grow" />
      {selection && (
        <span>
          {selection.words === 1 ? "1 word" : `${selection.words} words`}, {selection.chars} characters selected
        </span>
      )}
    </footer>
  );
}
