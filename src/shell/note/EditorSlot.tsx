import { useCallback, useDeferredValue, useEffect, useMemo, useRef } from "react";
import { backend } from "../../core/backend";
import { useNotes, useTags } from "../../core/hooks";
import { alive, parsed } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { Editor, type EditorHandle } from "../../editor";
import { editors } from "./editors";

interface Props {
  id: Id;
  onSelection?(sel: { words: number; chars: number } | null): void;
  /** A kept version of the note to read, in place of its text: `key` names it for the editor,
   *  so each version is a document of its own. Nothing typed, nothing written. */
  frozen?: { key: string; body: string };
}

/** The one place the editor is mounted: the store's records and actions as its props. */
export function EditorSlot({ id, onSelection, frozen }: Props) {
  const live = useStore((s) => s.notes[id]?.body ?? "");
  const body = frozen?.body ?? live;
  const readOnly = useStore((s) => s.notes[id]?.deleted != null) || frozen !== undefined;
  const focusMode = useStore((s) => s.focus);
  const font = useStore((s) => s.app.editorFont);
  const size = useStore((s) => s.app.editorSize);
  const width = useStore((s) => s.app.editorWidth);
  const spellcheck = useStore((s) => s.app.spellcheck);
  const remote = useStore((s) => s.remote);
  // the lists the editor completes from follow the typing a moment later, not key by key
  const all = useDeferredValue(useNotes());
  const tagCounts = useDeferredValue(useTags());
  const handle = useRef<EditorHandle>(null);
  /** The text the editor last gave: anything else in the store came from outside it. */
  const own = useRef(body);

  useEffect(() => {
    if (frozen) return;
    editors.set(id, handle);
    return () => void editors.delete(id);
  }, [id, frozen]);

  // the editor owns the text while the note is open; a change from outside it (another
  // computer through `remote`, a link renamed from another note) is handed to it
  useEffect(() => {
    if (frozen || body === own.current) return;
    own.current = body;
    handle.current?.replace(body);
  }, [body, remote, frozen]);

  const typography = useMemo(() => ({ font, size, width }), [font, size, width]);
  const notes = useMemo(
    () => all.filter((n) => alive(n) && n.id !== id).map((n) => ({ id: n.id, title: n.title, excerpt: parsed(n).excerpt })),
    [all, id],
  );
  const templates = useMemo(
    () => all.filter((n) => n.template && n.deleted === null).map((n) => ({ id: n.id, title: n.title, body: n.body })),
    [all],
  );
  const tags = useMemo(() => tagCounts.map(([tag]) => tag), [tagCounts]);

  const onChange = useCallback(
    (next: string) => {
      if (frozen) return;
      own.current = next;
      useStore.getState().updateNote(id, { body: next });
    },
    [id, frozen],
  );
  const s = useStore.getState;

  return (
    <Editor
      ref={handle}
      noteId={frozen?.key ?? id}
      value={body}
      onChange={onChange}
      readOnly={readOnly}
      focusMode={focusMode}
      typography={typography}
      spellcheck={spellcheck}
      notes={notes}
      tags={tags}
      templates={templates}
      onOpenNote={(title, where) => void s().openByTitle(title, where)}
      onOpenTag={(tag) => s().setScope({ kind: "tag", tag })}
      onOpenUrl={(url) => void backend().then((b) => b.openExternal(url))}
      attach={s().attach}
      resolveUrl={s().attachmentUrl}
      onSelection={onSelection}
    />
  );
}
