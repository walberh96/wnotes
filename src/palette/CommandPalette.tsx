import { useEffect, useMemo, useRef, useState } from "react";
import { folderName, searchNotes, useStore } from "../vault/store";

interface Entry {
  key: string;
  glyph: string;
  glyphColor?: string;
  label: React.ReactNode;
  hint?: string;
  run: () => void;
}

/** Highlights the matching fragment without using innerHTML. */
function highlight(text: string, query: string): React.ReactNode {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (!query || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const setPalette = useStore((s) => s.setPalette);
  const notes = useStore((s) => s.vault.notes);
  const folders = useStore((s) => s.vault.folders);
  const selectNote = useStore((s) => s.selectNote);
  const createNote = useStore((s) => s.createNote);
  const updateNote = useStore((s) => s.updateNote);
  const current = useStore((s) => s.current);
  const closeVault = useStore((s) => s.closeVault);
  const setPasswordDialog = useStore((s) => s.setPasswordDialog);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(!useStore.getState().paletteOpen);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPalette]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
    }
  }, [open]);

  const entries = useMemo<Entry[]>(() => {
    const close = () => setPalette(false);
    const q = query.trim();

    if (!q) {
      return [
        {
          key: "new-note",
          glyph: "✎",
          glyphColor: "var(--ac-light)",
          label: "New note",
          hint: "Ctrl N",
          run: () => {
            createNote("note");
            close();
          },
        },
        {
          key: "new-todo",
          glyph: "✓",
          glyphColor: "var(--ok)",
          label: "New todo",
          hint: "Ctrl ⇧ N",
          run: () => {
            createNote("todo");
            close();
          },
        },
        {
          key: "password",
          glyph: "\u{1F511}",
          label: current?.protected ? "Vault password…" : "Add a vault password…",
          run: () => {
            close();
            setPasswordDialog(true);
          },
        },
        {
          key: "close-vault",
          glyph: "↩",
          label: "Close vault",
          run: () => {
            close();
            void closeVault().catch(() => {});
          },
        },
      ];
    }

    const matches = searchNotes(notes, q)
      .slice()
      .sort((a, b) => b.updated - a.updated)
      .slice(0, 8)
      .map<Entry>((n) => ({
        key: n.id,
        glyph: n.kind === "todo" ? "✓" : "✎",
        glyphColor: n.kind === "todo" ? "var(--ok)" : "var(--ac-light)",
        label: highlight(n.title || "Untitled", q),
        hint: folderName(folders, n.folder),
        run: () => {
          selectNote(n.id);
          close();
        },
      }));

    return [
      ...matches,
      {
        key: "create-with-title",
        glyph: "+",
        label: `Create note “${q}”`,
        run: () => {
          const id = createNote("note");
          updateNote(id, { title: q });
          close();
        },
      },
    ];
  }, [
    query,
    notes,
    folders,
    createNote,
    updateNote,
    selectNote,
    current,
    closeVault,
    setPasswordDialog,
    setPalette,
  ]);

  useEffect(() => {
    if (cursor >= entries.length) setCursor(Math.max(0, entries.length - 1));
  }, [entries.length, cursor]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, query]);

  if (!open) return null;

  return (
    <div className="palette-scrim" onMouseDown={() => setPalette(false)}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={query}
          placeholder="Search notes or run a command…"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setPalette(false);
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(c + 1, entries.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(c - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              entries[cursor]?.run();
            }
          }}
        />
        <div className="palette-list" ref={listRef}>
          {entries.map((entry, i) => (
            <div
              key={entry.key}
              data-active={i === cursor}
              className={`palette-row${i === cursor ? " active" : ""}`}
              onMouseEnter={() => setCursor(i)}
              onClick={entry.run}
            >
              <span className="glyph" style={{ color: entry.glyphColor }}>
                {entry.glyph}
              </span>
              <span className="label">{entry.label}</span>
              {entry.hint && <span className="hint">{entry.hint}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
