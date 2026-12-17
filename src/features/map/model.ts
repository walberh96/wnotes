/** The map's notes and links, made from the vault's records: each note with its hue and size. */
import { alive, buildTree, hueOf, parsed, type Graph, type TreeNode } from "../../core/select";
import type { Folder, Hue, Id, Note } from "../../core/types";
import { nearOf, NONE, type Near } from "./focus";

export interface MapNode {
  id: Id;
  title: string;
  folder: Id | null;
  /** `null`: no hue of its own nor of a notebook; drawn in a neutral. */
  hue: Hue | null;
  /** How many notes it is linked with. */
  links: number;
}

export interface MapModel {
  nodes: MapNode[];
  edges: Graph["edges"];
  near: Near;
}

/** A legend entry: a notebook that holds notes of the map. */
export interface Notebook {
  /** The folder's id, or `NONE`. */
  key: string;
  name: string;
  hue: Hue | null;
  count: number;
}

/** A disc's radius: larger the more links, and never huge. */
export const radiusOf = (links: number) => Math.min(18, 4 + 2.2 * Math.sqrt(links));

export function modelOf(graph: Graph, notes: Record<Id, Note>, folders: Folder[]): MapModel {
  const known = new Set(folders.map((f) => f.id));
  return {
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      title: n.title.trim() || "Untitled",
      // a note whose folder is gone counts as outside every notebook
      folder: n.folder && known.has(n.folder) ? n.folder : null,
      hue: notes[n.id] ? hueOf(notes[n.id], folders) : null,
      links: n.links,
    })),
    edges: graph.edges,
    near: nearOf(graph.edges),
  };
}

/** The notebooks that hold notes of the map, in the navigator's order; the notes outside every one last. */
export function notebooksOf(nodes: readonly MapNode[], folders: Folder[]): Notebook[] {
  const count = new Map<string, number>();
  for (const n of nodes) count.set(n.folder ?? NONE, (count.get(n.folder ?? NONE) ?? 0) + 1);
  const out: Notebook[] = [];
  const walk = (list: TreeNode[], inherited: Hue | null) => {
    for (const f of list) {
      // its own color, else its nearest parent's: the hue its notes show
      const hue = f.color ?? inherited;
      if (count.has(f.id)) out.push({ key: f.id, name: f.name, hue, count: count.get(f.id)! });
      walk(f.children, hue);
    }
  };
  walk(buildTree(folders), null);
  if (count.has(NONE)) out.push({ key: NONE, name: "No notebook", hue: null, count: count.get(NONE)! });
  return out;
}

/** One note with what it links to and what links to it, and the links among them. */
export function around(graph: Graph, id: Id): Graph {
  const keep = new Set<Id>([id]);
  for (const e of graph.edges) {
    if (e.from === id) keep.add(e.to);
    if (e.to === id) keep.add(e.from);
  }
  const edges = graph.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  const degree = new Map<Id, number>();
  for (const e of edges) for (const end of [e.from, e.to]) degree.set(end, (degree.get(end) ?? 0) + 1);
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)).map((n) => ({ ...n, links: degree.get(n.id) ?? 0 })),
    edges,
  };
}

/** Everything of the notes the map is made from. Typing prose in a note leaves it the same. */
export function signature(notes: Note[]): string {
  return notes
    .filter(alive)
    .map((n) => [n.id, n.title, n.folder, n.color, ...parsed(n).links].join("\t"))
    .join("\n");
}
