import { useEffect } from "react";
import { NoteEditor } from "../editor/NoteEditor";
import { FolderTree } from "../folders/FolderTree";
import { NoteList } from "../notes/NoteList";
import { CommandPalette } from "../palette/CommandPalette";
import { TodoEditor } from "../todo/TodoEditor";
import { ErrorBanner } from "../ui/ErrorBanner";
import { SaveIndicator } from "../ui/SaveIndicator";
import { useAutoLock } from "../vault/useAutoLock";
import { useAutosave } from "../vault/useAutosave";
import { useStore } from "../vault/store";
import { VaultPasswordDialog } from "../vaults/VaultPasswordDialog";

export function Workspace() {
  const notes = useStore((s) => s.vault.notes);
  const selectedNote = useStore((s) => s.selectedNote);
  const createNote = useStore((s) => s.createNote);
  const isProtected = useStore((s) => s.current?.protected ?? false);

  useAutosave();
  useAutoLock(isProtected);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        createNote(e.shiftKey ? "todo" : "note");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createNote]);

  const note = notes.find((n) => n.id === selectedNote) ?? null;

  return (
    <>
      <div className="workspace">
        <div className="col-folders">
          <FolderTree />
        </div>

        <div className="col-notes">
          <NoteList />
        </div>

        <div className="col-editor">
          {note ? (
            <>
              <div className="doc" key={note.id}>
                {note.kind === "todo" ? (
                  <TodoEditor note={note} />
                ) : (
                  <NoteEditor note={note} />
                )}
              </div>
              <div className="doc-foot">
                <span className="kbd">Ctrl</span>
                <span className="kbd">K</span>
                <span>commands</span>
                <SaveIndicator />
              </div>
            </>
          ) : (
            <div className="empty-state">
              <div>
                <div className="glyph">&#9998;</div>
                Pick a note, or start a new one
                <div style={{ marginTop: 14 }}>
                  <span className="kbd">Ctrl</span> <span className="kbd">N</span>
                </div>
              </div>
            </div>
          )}
          <ErrorBanner />
        </div>
      </div>

      <CommandPalette />
      <VaultPasswordDialog />
    </>
  );
}
