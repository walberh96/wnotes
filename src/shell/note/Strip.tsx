import { motion } from "motion/react";
import { useMemo } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { outlineOf } from "../../core/markdown";
import { backlinksOf, folderPath, hueOf, parsed } from "../../core/select";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { LocalMap } from "../../features/map";
import { spring } from "../../ui/motion";
import { STRIP_WIDTH } from "../layout";
import { whenFull, whenShort } from "../when";
import { editors } from "./editors";
import "./note.css";

/** Beside the note: its outline, the notes that link to it, its tags, its details. */
export function Strip({ id }: { id: Id }) {
  const note = useStore((s) => s.notes[id]);
  const vault = useStore((s) => s.current?.name ?? "");
  const notes = useNotes();
  const folders = useFolders();
  const body = note?.body ?? "";
  const outline = useMemo(() => outlineOf(body), [body]);
  const back = useMemo(() => (note ? backlinksOf(notes, note) : []), [notes, note]);
  const s = useStore.getState;
  if (!note) return null;
  const top = Math.min(...outline.map((h) => h.level));
  const path = [vault, ...folderPath(folders, note.folder)];

  return (
    <motion.aside
      className="strip"
      aria-label="About this note"
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: STRIP_WIDTH, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={spring.snap}
    >
      <div className="strip-in" style={{ width: STRIP_WIDTH }}>
        <h4 className="eyebrow">Outline</h4>
        {outline.length ? (
          <ul className="strip-outline">
            {outline.map((h) => (
              <li key={h.line}>
                <button
                  type="button"
                  className="clip"
                  title={h.text}
                  style={{ paddingLeft: 10 + (h.level - top) * 10 }}
                  onClick={() => editors.get(id)?.current?.goToLine(h.line)}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="strip-none">Headings show here.</p>
        )}

        <h4 className="eyebrow">Linked from</h4>
        {back.length ? (
          back.map((b) => {
            const folder = b.folder ? s().folders[b.folder] : undefined;
            return (
              <button key={b.id} type="button" className="backlink" data-hue={hueOf(b, folders) ?? "none"} onClick={() => s().openNote(b.id)}>
                <span className="backlink-title">{b.title || "Untitled"}</span>
                <small>
                  <i className="dot" />
                  <span className="clip">
                    {folder ? `${folder.name} · ` : ""}
                    {whenShort(b.updated)}
                  </span>
                </small>
              </button>
            );
          })
        ) : (
          <p className="strip-none">No note links here yet.</p>
        )}

        {back.length + parsed(note).links.length > 0 && (
          <>
            <h4 className="eyebrow">Map</h4>
            <LocalMap noteId={id} />
          </>
        )}

        <h4 className="eyebrow">Tags</h4>
        {parsed(note).tags.length ? (
          <div className="strip-tags">
            {parsed(note).tags.map((t) => (
              <button key={t} type="button" className="tag" data-tip={`See the notes tagged #${t}`} onClick={() => s().setScope({ kind: "tag", tag: t })}>
                #{t}
              </button>
            ))}
          </div>
        ) : (
          <p className="strip-none">Write #a-tag anywhere in the note.</p>
        )}

        <h4 className="eyebrow">Details</h4>
        <dl className="strip-details selectable">
          <dt>Created</dt>
          <dd>{whenFull(note.created)}</dd>
          <dt>Modified</dt>
          <dd>{whenFull(note.updated)}</dd>
          <dt>Notebook</dt>
          <dd title={path.join(" / ")}>{path.join(" / ")}</dd>
        </dl>
      </div>
    </motion.aside>
  );
}
