import { useMemo } from "react";
import { useFolders, useNotes } from "../../core/hooks";
import { graphOf, type Graph } from "../../core/select";
import { useStore } from "../../core/store";
import { modelOf, signature, type MapModel } from "./model";

/** The last graph made, shared by the screen and the small map: both read the same vault. */
let last: { sig: string; graph: Graph } | null = null;

/** The vault's graph. It is made again only when a link, a title, a notebook or a color changes:
 *  typing prose in a note costs the map nothing. */
export function useGraph(): Graph {
  const notes = useNotes();
  return useMemo(() => {
    const sig = signature(notes);
    if (last?.sig !== sig) last = { sig, graph: graphOf(notes) };
    return last.graph;
  }, [notes]);
}

/** A graph with each note's hue and size, ready to draw. */
export function useModel(graph: Graph): MapModel {
  const folders = useFolders();
  // the notes are read as they are when the graph changes: its signature holds all the model takes from them
  return useMemo(() => modelOf(graph, useStore.getState().notes, folders), [graph, folders]);
}
