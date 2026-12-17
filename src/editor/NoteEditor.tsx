import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { useEffect, useRef } from "react";
import { useStore } from "../vault/store";
import type { Note } from "../vault/types";
import { livePreview, quoteLines } from "./livePreview";
import { noirHighlight, noirTheme } from "./theme";

export function NoteEditor({ note }: { note: Note }) {
  const updateNote = useStore((s) => s.updateNote);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const title = useRef<HTMLInputElement>(null);

  // An untitled note is a freshly created one: put the cursor there so Ctrl+N
  // leaves you typing instead of hunting for the field.
  useEffect(() => {
    if (!note.title) title.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // The state is recreated per note so undo history does not leak from one
  // note into the next.
  useEffect(() => {
    if (!host.current) return;

    const state = EditorState.create({
      doc: note.body,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ base: markdownLanguage, addKeymap: false }),
        noirTheme,
        noirHighlight,
        livePreview,
        quoteLines,
        placeholder("Start writing. Markdown renders as you go."),
        EditorView.lineWrapping,
        EditorView.updateListener.of((u) => {
          if (u.docChanged) {
            updateNote(note.id, { body: u.state.doc.toString() });
          }
        }),
      ],
    });

    const instance = new EditorView({ state, parent: host.current });
    view.current = instance;
    return () => {
      instance.destroy();
      view.current = null;
    };
    // `note.body` is deliberately left out: while mounted the editor is the
    // source of truth, and re-injecting would clobber what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  return (
    <>
      <span className="pill">&#9998; Note</span>
      <input
        ref={title}
        className="doc-title"
        value={note.title}
        placeholder="Untitled"
        spellCheck={false}
        onChange={(e) => updateNote(note.id, { title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            view.current?.focus();
          }
        }}
      />
      <div className="doc-meta">{metaLine(note)}</div>
      <div className="cm-host" ref={host} />
    </>
  );
}

export function metaLine(note: Note): string {
  return new Intl.DateTimeFormat("en", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(note.updated));
}
