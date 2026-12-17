import { motion } from "motion/react";
import { useMemo, type Ref } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { alive, backlinksOf, findByTitle, folderPath, hueOf, parsed } from "../../core/select";
import type { Id } from "../../core/types";
import { spring } from "../../ui/motion";

/** Beside a lit note: its title, its notebook, and how many notes link to it and from it.
 *  The engine moves it; a screen reader gets the same from the list. */
export function HoverCard({ id, ref }: { id: Id; ref: Ref<HTMLDivElement> }) {
  const notes = useNotes();
  const folders = useFolders();
  const info = useMemo(() => {
    const note = notes.find((n) => n.id === id);
    if (!note) return null;
    const living = notes.filter(alive);
    const to = new Set(parsed(note).links.map((title) => findByTitle(living, title)?.id).filter((t) => t && t !== id));
    return {
      title: note.title.trim() || "Untitled",
      where: folderPath(folders, note.folder).join(" / ") || "No notebook",
      hue: hueOf(note, folders),
      from: backlinksOf(notes, note).length,
      to: to.size,
    };
  }, [notes, folders, id]);
  if (!info) return null;

  return (
    <motion.div
      ref={ref}
      className={`map-card ${info.hue ? "" : "map-plain"}`}
      data-hue={info.hue ?? undefined}
      aria-hidden="true"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: spring.fade }}
      transition={spring.snap}
    >
      <strong className="map-card-title">{info.title}</strong>
      <span className="map-card-where">
        <i className="dot" />
        <span className="clip">{info.where}</span>
      </span>
      <span className="map-card-links">
        Linked from <b>{info.from}</b> · Links to <b>{info.to}</b>
      </span>
    </motion.div>
  );
}
