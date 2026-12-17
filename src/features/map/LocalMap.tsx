import { useMemo } from "react";
import type { Id } from "../../core/types";
import { MapCanvas } from "./MapCanvas";
import { around } from "./model";
import { useGraph, useModel } from "./useGraph";
import "./map.css";

/** Around the framed notes: a title hangs under each. */
const PAD = { top: 20, right: 40, bottom: 32, left: 40 };

/** A small map of one note with what it links to and what links to it, for the strip beside
 *  an open note. The note carries the ring; clicking a neighbour opens it. */
export function LocalMap({ noteId }: { noteId: Id }) {
  const graph = useGraph();
  const model = useModel(useMemo(() => around(graph, noteId), [graph, noteId]));
  const others = model.nodes.length - 1;
  const label = `Map of this note and the ${others} ${others === 1 ? "note" : "notes"} linked with it.`;

  return (
    <div className="map-local">
      <MapCanvas model={model} active={noteId} local pad={PAD} label={label} />
      {others < 1 && <p className="map-local-none">No links to or from this note yet.</p>}
    </div>
  );
}
