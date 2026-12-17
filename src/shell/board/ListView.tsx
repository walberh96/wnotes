import { motion } from "motion/react";
import { memo, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useFolders } from "../../core/hooks";
import { hueOf } from "../../core/select";
import { useStore } from "../../core/store";
import type { Note } from "../../core/types";
import { DEAL_AFTER, spring } from "../../ui/motion";
import { useArrival } from "../frame/arrival";
import { Row } from "./Row";
import { noteClick } from "./useNoteClick";
import "./board.css";

/** Rows rendered at first, and how many more each time the end comes near. */
const STEP = 120;

/** The same notes as the board, as dense rows. */
export const ListView = memo(function ListView({ notes }: { notes: Note[] }) {
  const folders = useFolders();
  const byId = useStore((s) => s.folders);
  const selected = useStore((s) => s.selected);
  const density = useStore((s) => s.settings.density);
  const scroller = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(STEP);
  const delay = useArrival();

  const more = useCallback(() => {
    const el = scroller.current;
    if (el && el.scrollTop + el.clientHeight > el.scrollHeight - 900) setLimit((l) => (l < notes.length ? l + STEP : l));
  }, [notes.length]);
  useEffect(more, [more, limit]);

  const click = useCallback((e: MouseEvent, id: string) => noteClick(e, id, notes.map((n) => n.id)), [notes]);

  return (
    <div className="board-scroll" ref={scroller} onScroll={more}>
      <motion.div
        className={`rows ${density}`}
        role="list"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring.pop, delay: delay + DEAL_AFTER }}
      >
        <div className="rows-head eyebrow" aria-hidden="true">
          <span />
          <span>Title</span>
          <span />
          <span>Notebook</span>
          <span>Tasks</span>
          <span>Edited</span>
        </div>
        {notes.slice(0, limit).map((n) => (
          <Row
            key={n.id}
            note={n}
            hue={hueOf(n, folders)}
            notebook={n.folder ? (byId[n.folder]?.name ?? null) : null}
            selected={selected.includes(n.id)}
            onClick={click}
          />
        ))}
      </motion.div>
    </div>
  );
});
