import { useEffect, useRef, type KeyboardEvent } from "react";
import type { Id } from "../../core/types";
import type { MapNode } from "./model";

interface Props {
  /** The notes on the map, the most linked first. */
  nodes: MapNode[];
  /** Each note's notebook, by the note's folder. */
  nameOf(folder: Id | null): string;
  onOpen(id: Id, tab: boolean): void;
  /** A row took the focus, or none has it: the map lights that note. */
  onFocus(id: Id | null): void;
  /** Alt with an arrow: the note moves on the map. */
  onNudge(id: Id, dx: number, dy: number): void;
}

const STEP = 24;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};

/** The map as a list, for a keyboard and a screen reader: every note a button with its link
 *  count. Tab walks them, Enter opens, and the note under the focus is lit on the map. */
export function NoteList({ nodes, nameOf, onOpen, onFocus, onNudge }: Props) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector("button")?.focus({ preventScroll: true });
    return () => onFocus(null);
    // on opening only
  }, []);

  const keys = (e: KeyboardEvent, id: Id) => {
    const by = e.altKey ? ARROWS[e.key] : undefined;
    if (!by) return;
    e.preventDefault();
    onNudge(id, by[0], by[1]);
  };

  return (
    <div className="map-list">
      {nodes.length ? (
        <ul ref={list}>
          {nodes.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className={`map-row ${n.hue ? "" : "map-plain"}`}
                data-hue={n.hue ?? undefined}
                aria-label={`${n.title}, ${nameOf(n.folder)}, ${n.links} ${n.links === 1 ? "link" : "links"}`}
                onClick={(e) => onOpen(n.id, e.ctrlKey || e.metaKey)}
                onFocus={() => onFocus(n.id)}
                onKeyDown={(e) => keys(e, n.id)}
              >
                <i className="dot" />
                <span className="clip">{n.title}</span>
                <span className="map-n">{n.links}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="map-list-none">No note matches.</p>
      )}
      <p className="map-list-hint">Enter opens a note. Alt with an arrow moves it on the map.</p>
    </div>
  );
}
