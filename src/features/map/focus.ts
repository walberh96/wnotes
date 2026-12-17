/** Which notes the map shows and which it lights: neighbours, the legend's filter, the search. */
import type { Graph } from "../../core/select";
import type { Id } from "../../core/types";

export type Near = Map<Id, Set<Id>>;

/** A legend entry's key: a folder's id, or `NONE` for the notes outside every notebook. */
export const NONE = "none";

interface Node {
  id: Id;
  title: string;
  folder: Id | null;
  links: number;
}

/** Each note's neighbours: the notes one link away, whichever way the link points. */
export function nearOf(edges: Graph["edges"]): Near {
  const near: Near = new Map();
  const add = (a: Id, b: Id) => (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b);
  for (const e of edges) {
    add(e.from, e.to);
    add(e.to, e.from);
  }
  return near;
}

/** A note and its neighbours: what hovering it lights. */
export function litBy(id: Id, near: Near): Set<Id> {
  return new Set([id, ...(near.get(id) ?? [])]);
}

export interface Filter {
  /** A legend entry's key: only that notebook and what it links to. `null`: every notebook. */
  notebook: string | null;
  /** Whether the notes with no link at all are shown. */
  loose: boolean;
}

/** The notes the filter leaves on the map. */
export function shownOf(nodes: readonly Node[], near: Near, filter: Filter): Set<Id> {
  const shown = new Set<Id>();
  for (const n of nodes) {
    if (filter.notebook !== null && (n.folder ?? NONE) !== filter.notebook) continue;
    if (n.links === 0 && !filter.loose) continue;
    shown.add(n.id);
    // a notebook comes with what it links to, wherever that lives
    if (filter.notebook !== null) near.get(n.id)?.forEach((id) => shown.add(id));
  }
  return shown;
}

/** How many links join two notes that are both shown. */
export function linksAmong(edges: Graph["edges"], shown: Set<Id>): number {
  return edges.reduce((n, e) => n + Number(shown.has(e.from) && shown.has(e.to)), 0);
}

/** Lower case, without accents: "Café" is found by "cafe". */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The notes whose title holds the query, best first: a title that starts with it, then the most linked. */
export function matchesOf<N extends Node>(nodes: readonly N[], query: string): N[] {
  const q = fold(query.trim());
  if (!q) return [];
  const starts = (n: N) => Number(fold(n.title).startsWith(q));
  return nodes
    .filter((n) => fold(n.title).includes(q))
    .sort((a, b) => starts(b) - starts(a) || b.links - a.links || a.title.localeCompare(b.title));
}
