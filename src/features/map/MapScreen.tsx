import { Waypoints } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useFolders } from "../../core/hooks";
import { useStore } from "../../core/store";
import type { Id } from "../../core/types";
import { boxOf, type Box } from "../../ui/place";
import { Popover } from "../../ui/Popover";
import { linksAmong, matchesOf, shownOf } from "./focus";
import { MapBar } from "./MapBar";
import { MapCanvas, type MapHandle } from "./MapCanvas";
import { notebooksOf } from "./model";
import { NoteList } from "./NoteList";
import { useGraph, useModel } from "./useGraph";
import "./map.css";

/** Around the framed graph: the bar above, titles below. */
const PAD = { top: 86, right: 56, bottom: 60, left: 56 };
/** Pixels an arrow key moves the view, and how much a key zooms. */
const STEP = 90;
const ZOOM = 1.35;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The map of notes: the vault's notes joined by their links, to explore how they connect. */
export function MapScreen() {
  const model = useModel(useGraph());
  const folders = useFolders();
  const active = useStore((s) => s.active);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [loose, setLoose] = useState(true);
  const [list, setList] = useState<Box | null>(null);
  const map = useRef<MapHandle>(null);
  /** Which match Enter flies to next. */
  const turn = useRef(0);

  const notebooks = useMemo(() => notebooksOf(model.nodes, folders), [model, folders]);
  // a notebook that left the legend (emptied, deleted) no longer filters
  const notebook = notebooks.some((n) => n.key === picked) ? picked : null;
  const shown = useMemo(() => shownOf(model.nodes, model.near, { notebook, loose }), [model, notebook, loose]);
  const notes = useMemo(
    () => model.nodes.filter((n) => shown.has(n.id)).sort((a, b) => b.links - a.links || a.title.localeCompare(b.title)),
    [model, shown],
  );
  const found = useMemo(() => matchesOf(notes, query), [notes, query]);
  const matches = useMemo(() => (query.trim() ? new Set(found.map((n) => n.id)) : null), [found, query]);
  const links = useMemo(() => linksAmong(model.edges, shown), [model, shown]);
  const looseCount = useMemo(() => model.nodes.filter((n) => !n.links).length, [model]);

  // the camera goes to what a filter leaves
  const was = useRef({ notebook, loose });
  useEffect(() => {
    if (was.current.notebook !== notebook || was.current.loose !== loose) map.current?.fit();
    was.current = { notebook, loose };
  }, [notebook, loose]);

  const keys = (e: KeyboardEvent) => {
    const from = e.target as Element;
    // not while typing, and not from the list, which floats outside the screen but still reports its keys here
    if (e.ctrlKey || e.metaKey || e.altKey || !e.currentTarget.contains(from) || from.closest("input, textarea, [contenteditable]")) return;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => map.current?.pan(STEP, 0),
      ArrowRight: () => map.current?.pan(-STEP, 0),
      ArrowUp: () => map.current?.pan(0, STEP),
      ArrowDown: () => map.current?.pan(0, -STEP),
      "+": () => map.current?.zoom(ZOOM),
      "=": () => map.current?.zoom(ZOOM),
      "-": () => map.current?.zoom(1 / ZOOM),
      "0": () => map.current?.fit(),
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    moves[e.key]();
  };

  const open = (id: Id, tab: boolean) => {
    setList(null);
    useStore.getState().openNote(id, tab ? "tab" : "here");
  };

  if (!model.nodes.length) {
    return (
      <section className="map map-empty" aria-label="Map">
        <span className="map-empty-icon">
          <Waypoints />
        </span>
        <h2>No notes to map yet</h2>
        <p>Notes you write show here as dots, joined by the links between them.</p>
      </section>
    );
  }

  return (
    <section className="map" aria-label="Map" onKeyDown={keys}>
      <MapBar
        query={query}
        hits={found.length}
        onQuery={(q) => {
          turn.current = 0;
          setQuery(q);
        }}
        onNext={() => found.length && map.current?.flyTo(found[turn.current++ % found.length].id)}
        notebooks={notebooks}
        notebook={notebook}
        onNotebook={setPicked}
        loose={loose}
        looseCount={looseCount}
        onLoose={setLoose}
        onList={(at) => setList(boxOf(at))}
        onFit={() => map.current?.fit()}
        onReset={() => map.current?.reset()}
      />
      <MapCanvas
        ref={map}
        model={model}
        shown={shown}
        matches={matches}
        active={active}
        pad={PAD}
        label={`Map of ${count(notes.length, "note")} and ${count(links, "link")}. Arrows move it, plus and minus zoom, 0 fits. The List button has every note as a button.`}
      >
        {!model.edges.length && (
          <div className="map-none">
            <h2>No links yet</h2>
            <p>
              Type <code>[[</code> in a note to link it to another
            </p>
          </div>
        )}
      </MapCanvas>
      <p className="map-counts" role="status">
        {count(notes.length, "note")} · {count(links, "link")}
      </p>
      <Popover anchor={list} side="bottom-end" onClose={() => setList(null)} label="The notes on the map">
        <NoteList
          nodes={query.trim() ? found : notes}
          nameOf={(folder) => notebooks.find((n) => n.key === folder)?.name ?? "No notebook"}
          onOpen={open}
          onFocus={(id) => map.current?.focus(id)}
          onNudge={(id, dx, dy) => map.current?.nudge(id, dx, dy)}
        />
      </Popover>
    </section>
  );
}
