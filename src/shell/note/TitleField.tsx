import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../../core/store";
import type { Note } from "../../core/types";
import { editors } from "./editors";
import "./note.css";

/** The note's title, a field of its own: its text is kept here while it is typed and given
 *  to the store when it is left or Enter is pressed, so the links to the note are rewritten
 *  once, not on every key. */
export function TitleField({ note, autoFocus }: { note: Note; autoFocus: boolean }) {
  const [text, setText] = useState(note.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  const readOnly = note.deleted !== null;

  // a title changed elsewhere (another computer, a version put back) shows unless it is being typed
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(note.title);
  }, [note.title]);

  // as tall as its text: a long title wraps, it is never cut
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    // the pane's width is what rewraps the title; its own box is not watched, since fitting
    // changes it (an observer that changes what it observes is reported as a loop)
    const seen = new ResizeObserver(fit);
    seen.observe(el.closest(".pane") ?? el.parentElement!);
    return () => seen.disconnect();
  }, [text]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const commit = () => {
    const title = text.replace(/\s+/g, " ").trim();
    if (title !== text) setText(title);
    if (title !== note.title) useStore.getState().renameNote(note.id, title);
  };

  return (
    <textarea
      ref={ref}
      className="note-title"
      rows={1}
      value={text}
      placeholder="Untitled"
      aria-label="Title"
      readOnly={readOnly}
      spellCheck={false}
      onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "ArrowDown") {
          e.preventDefault();
          commit();
          editors.get(note.id)?.current?.focus();
        }
      }}
    />
  );
}
