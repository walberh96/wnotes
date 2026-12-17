/** What the screens ask about the open vault's records. Pure functions: no state, no effects. */
import { excerptOf, linksOf, progressOf, statsOf, tagsOf, tasksOf, type Stats, type Task } from "./markdown";
import type { Folder, Id, Note, Sort } from "./types";

/** Which notes a board or a list shows. */
export type Scope =
  | { kind: "all" }
  | { kind: "pinned" }
  | { kind: "folder"; id: Id }
  | { kind: "tag"; tag: string }
  | { kind: "daily" }
  | { kind: "templates" }
  | { kind: "archive" }
  | { kind: "trash" };

export interface TreeNode extends Folder {
  children: TreeNode[];
}

export interface Parsed {
  tags: string[];
  links: string[];
  tasks: Task[];
  excerpt: string;
  stats: Stats;
}

const cache = new WeakMap<Note, Parsed>();

/** What a note's body holds, read once per revision: a changed note is a new object. */
export function parsed(note: Note): Parsed {
  let p = cache.get(note);
  if (!p) {
    p = {
      tags: tagsOf(note.body),
      links: linksOf(note.body).map((l) => l.title),
      tasks: tasksOf(note.body),
      excerpt: excerptOf(note.body),
      stats: statsOf(note.body),
    };
    cache.set(note, p);
  }
  return p;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Neither trashed, archived nor a template: what "all notes" means. */
export const alive = (n: Note) => n.deleted === null && !n.archived && !n.template;

/** The id and every folder under it. */
export function descendantIds(folders: Folder[], root: Id): Id[] {
  const out = [root];
  for (let i = 0; i < out.length; i++) {
    for (const f of folders) if (f.parent === out[i] && !out.includes(f.id)) out.push(f.id);
  }
  return out;
}

export function inScope(note: Note, scope: Scope, folders: Folder[]): boolean {
  switch (scope.kind) {
    case "all":
      return alive(note);
    case "pinned":
      return alive(note) && note.pinned;
    case "folder":
      return alive(note) && note.folder !== null && descendantIds(folders, scope.id).includes(note.folder);
    case "tag":
      return alive(note) && parsed(note).tags.some((t) => same(t, scope.tag));
    case "daily":
      return alive(note) && note.daily !== null;
    case "templates":
      return note.template && note.deleted === null;
    case "archive":
      return note.archived && note.deleted === null;
    case "trash":
      return note.deleted !== null;
  }
}

/** Pinned first, then the order asked for. `manual` falls back to newest for notes not placed. */
export function sortNotes(notes: Note[], sort: Sort, manualOrder: Id[] = []): Note[] {
  const place = new Map(manualOrder.map((id, i) => [id, i]));
  const by: Record<Sort, (a: Note, b: Note) => number> = {
    updated: (a, b) => b.updated - a.updated,
    created: (a, b) => b.created - a.created,
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }),
    manual: (a, b) =>
      (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || b.updated - a.updated,
  };
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || by[sort](a, b));
}

/** A folder whose parent is missing goes to the root: an odd tree beats a vanished folder. */
export function buildTree(folders: Folder[]): TreeNode[] {
  const nodes = new Map(folders.map((f) => [f.id, { ...f, children: [] as TreeNode[] }]));
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent ? nodes.get(node.parent) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const order = (list: TreeNode[]) => {
    list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    list.forEach((n) => order(n.children));
  };
  order(roots);
  return roots;
}

/** The folder's names from the root down. */
export function folderPath(folders: Folder[], id: Id | null): string[] {
  const out: string[] = [];
  const seen = new Set<Id>();
  for (let f = folders.find((x) => x.id === id); f && !seen.has(f.id); f = folders.find((x) => x.id === f!.parent)) {
    seen.add(f.id);
    out.unshift(f.name);
  }
  return out;
}

/** The hue a note shows: its own, else its nearest folder's that has one. */
export function hueOf(note: Note, folders: Folder[]): Folder["color"] {
  if (note.color) return note.color;
  const seen = new Set<Id>();
  for (let f = folders.find((x) => x.id === note.folder); f && !seen.has(f.id); f = folders.find((x) => x.id === f!.parent)) {
    if (f.color) return f.color;
    seen.add(f.id);
  }
  return null;
}

/** Living notes in each folder, counting the folders under it. */
export function countByFolder(notes: Note[], folders: Folder[]): Map<Id, number> {
  const direct = new Map<Id, number>();
  for (const n of notes) if (alive(n) && n.folder) direct.set(n.folder, (direct.get(n.folder) ?? 0) + 1);
  return new Map(
    folders.map((f) => [f.id, descendantIds(folders, f.id).reduce((sum, id) => sum + (direct.get(id) ?? 0), 0)]),
  );
}

/** Every tag of the living notes with how many notes carry it, most used first. */
export function tagCounts(notes: Note[]): [tag: string, count: number][] {
  const counts = new Map<string, [string, number]>();
  for (const n of notes) {
    if (!alive(n)) continue;
    for (const tag of parsed(n).tags) {
      const entry = counts.get(tag.toLowerCase());
      if (entry) entry[1] += 1;
      else counts.set(tag.toLowerCase(), [tag, 1]);
    }
  }
  return [...counts.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** The note a `[[link]]` points at: the living note with that title, the newest if several. */
export function findByTitle(notes: Note[], title: string): Note | null {
  let found: Note | null = null;
  for (const n of notes) {
    if (n.deleted === null && same(n.title, title) && (!found || n.updated > found.updated)) found = n;
  }
  return found;
}

/** The living notes that link to this one. */
export function backlinksOf(notes: Note[], note: Note): Note[] {
  if (!note.title.trim()) return [];
  return notes.filter((n) => n.id !== note.id && alive(n) && parsed(n).links.some((t) => same(t, note.title)));
}

export interface NoteTask {
  note: Note;
  task: Task;
}

/** Every task of the living notes. */
export function allTasks(notes: Note[]): NoteTask[] {
  return notes.filter(alive).flatMap((note) => parsed(note).tasks.map((task) => ({ note, task })));
}

export type DueBucket = "overdue" | "today" | "upcoming" | "none";

/** `due` is `YYYY-MM-DD` or `YYYY-MM-DD HH:MM`, in the computer's own time. */
export function dueTime(due: string): number {
  const [day, time = "23:59"] = due.split(" ");
  return new Date(`${day}T${time}:00`).getTime();
}

export function dueBucket(due: string | null, now: number): DueBucket {
  if (!due) return "none";
  if (dueTime(due) < now) return "overdue";
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return dueTime(due) <= end.getTime() ? "today" : "upcoming";
}

export const dayOf = (time: number): string => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The living note of that day, if it was made. */
export function dailyNote(notes: Note[], day: string): Note | null {
  return notes.find((n) => n.daily === day && n.deleted === null) ?? null;
}

export interface Graph {
  nodes: { id: Id; title: string; folder: Id | null; links: number }[];
  edges: { from: Id; to: Id }[];
}

/** The living notes and the links between them, each pair once. */
export function graphOf(notes: Note[]): Graph {
  const living = notes.filter(alive);
  const edges = new Map<string, { from: Id; to: Id }>();
  const degree = new Map<Id, number>();
  for (const n of living) {
    for (const title of parsed(n).links) {
      const target = findByTitle(living, title);
      if (!target || target.id === n.id) continue;
      const key = [n.id, target.id].sort().join(" ");
      if (edges.has(key)) continue;
      edges.set(key, { from: n.id, to: target.id });
      degree.set(n.id, (degree.get(n.id) ?? 0) + 1);
      degree.set(target.id, (degree.get(target.id) ?? 0) + 1);
    }
  }
  return {
    nodes: living.map((n) => ({ id: n.id, title: n.title, folder: n.folder, links: degree.get(n.id) ?? 0 })),
    edges: [...edges.values()],
  };
}

export { progressOf };
