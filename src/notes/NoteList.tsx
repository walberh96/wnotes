import { useEffect, useRef, useState } from "react";
import { notesInFolder, progressOf, searchNotes, useStore } from "../vault/store";
import type { Note } from "../vault/types";

/** Today: `2:32 PM`. Yesterday: `Yesterday`. This year: `Aug 4`. Older: `Aug 4, 2025`. */
export function relativeTime(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const n = new Date(now);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(d, n)) {
    return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(d);
  }
  const yesterday = new Date(n);
  yesterday.setDate(n.getDate() - 1);
  if (sameDay(d, yesterday)) return "Yesterday";

  if (d.getFullYear() === n.getFullYear()) {
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(d);
  }
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

export function snippetOf(note: Note): string {
  if (note.kind === "todo") {
    const { done, total } = progressOf(note);
    if (total === 0) return "No tasks yet";
    return `${done} of ${total} done`;
  }
  const plain = note.body
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain || "Empty note";
}

export function NoteList() {
  const notes = useStore((s) => s.vault.notes);
  const folders = useStore((s) => s.vault.folders);
  const selectedFolder = useStore((s) => s.selectedFolder);
  const selectedNote = useStore((s) => s.selectedNote);
  const query = useStore((s) => s.query);
  const setQuery = useStore((s) => s.setQuery);
  const selectNote = useStore((s) => s.selectNote);
  const createNote = useStore((s) => s.createNote);
  const deleteNote = useStore((s) => s.deleteNote);

  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visible = searchNotes(notesInFolder(notes, folders, selectedFolder), query)
    .slice()
    .sort((a, b) => b.updated - a.updated);

  return (
    <>
      <div className="notes-head">
        <div className="search">
          <input
            ref={search}
            value={query}
            placeholder="Search…"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
        </div>
        <button className="new-btn" title="New" onClick={() => setMenuOpen((v) => !v)}>
          +
        </button>

        {menuOpen && (
          <>
            <div
              style={{ position: "fixed", inset: 0, zIndex: 39 }}
              onClick={() => setMenuOpen(false)}
            />
            <div className="menu" style={{ right: 12, top: 42 }}>
              <button
                onClick={() => {
                  createNote("note");
                  setMenuOpen(false);
                }}
              >
                <span style={{ color: "var(--ac-light)" }}>&#9998;</span> Note
              </button>
              <button
                onClick={() => {
                  createNote("todo");
                  setMenuOpen(false);
                }}
              >
                <span style={{ color: "var(--ok)" }}>&#10003;</span> Todo
              </button>
            </div>
          </>
        )}
      </div>

      <div className="notes-scroll">
        {visible.length === 0 ? (
          <div className="empty-state" style={{ height: 200 }}>
            <div>
              <div className="glyph">&#9635;</div>
              {query ? "No matches" : "Nothing here yet"}
            </div>
          </div>
        ) : (
          visible.map((n) => {
            const { done, total } = progressOf(n);
            return (
              <div
                key={n.id}
                draggable
                className={
                  "note-row" +
                  (selectedNote === n.id ? " active" : "") +
                  (dragging === n.id ? " dragging" : "")
                }
                onClick={() => selectNote(n.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setRowMenu({ x: e.clientX, y: e.clientY, id: n.id });
                }}
                onDragStart={(e) => {
                  e.dataTransfer.setData("wnotes/note", n.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(n.id);
                }}
                onDragEnd={() => setDragging(null)}
              >
                <div className="top">
                  <span className={`dot${n.kind === "todo" ? " todo" : ""}`} />
                  <span className="title">{n.title || "Untitled"}</span>
                  <span className="when">{relativeTime(n.updated)}</span>
                </div>
                <div className="snippet">{snippetOf(n)}</div>
                {n.kind === "todo" && total > 0 && (
                  <div className="progress">
                    <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {rowMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 39 }}
            onClick={() => setRowMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setRowMenu(null);
            }}
          />
          <div className="menu" style={{ left: rowMenu.x, top: rowMenu.y, position: "fixed" }}>
            <button
              className="danger"
              onClick={() => {
                deleteNote(rowMenu.id);
                setRowMenu(null);
              }}
            >
              Delete note
            </button>
          </div>
        </>
      )}
    </>
  );
}
