/** What the Tasks screen asks of the vault's tasks: which ones, under what heading, in what
 *  order, and what a gesture on one means. Pure functions: no state, no effects. */
import { sinkDone, type Task, type TaskState } from "../../core/markdown";
import { alive, dueBucket, dueTime, hueOf, parsed, type DueBucket } from "../../core/select";
import type { Folder, Hue, Id, Note } from "../../core/types";

/** What a row or a card shows of the note a task is a line of. */
export interface NoteInfo {
  id: Id;
  title: string;
  folder: Id | null;
  hue: Hue | null;
  tags: string[];
  /** "Move done to the end" would change it. */
  sinks: boolean;
}

export interface Entry {
  /** The same after a reorder or a change of state: its note, its words, and which of the
   *  equal ones it is. A line number would not survive `moveTask`. */
  key: string;
  note: NoteInfo;
  task: Task;
  /** The task it is a subtask of. */
  parent: Entry | null;
}

export const STATES: TaskState[] = ["todo", "doing", "done"];
export const STATE_LABEL: Record<TaskState, string> = { todo: "To do", doing: "Doing", done: "Done" };

const lead = (line: string) => /^\s*/.exec(line)![0].length;

/** Where a list item ends, as `moveTask` cuts it: the first line that is blank or not indented deeper. */
function itemEnd(lines: string[], start: number): number {
  const indent = lead(lines[start]);
  let end = start + 1;
  while (end < lines.length && lines[end].trim() !== "" && lead(lines[end]) > indent) end++;
  return end;
}

interface Shape {
  task: Task;
  key: string;
  /** Its parent's place in the list, or -1. */
  parent: number;
}
const shapes = new WeakMap<Note, { shape: Shape[]; sinks: boolean }>();

/** A note's tasks with their keys and parents, read once per revision: a changed note is a new object. */
function shapeOf(note: Note) {
  let s = shapes.get(note);
  if (!s) {
    const lines = note.body.split("\n");
    const open: { at: number; end: number }[] = [];
    const times = new Map<string, number>();
    const shape = parsed(note).tasks.map((task, at): Shape => {
      while (open.length && open[open.length - 1].end <= task.line) open.pop();
      const nth = times.get(task.text) ?? 0;
      times.set(task.text, nth + 1);
      const parent = open.length ? open[open.length - 1].at : -1;
      open.push({ at, end: itemEnd(lines, task.line) });
      return { task, key: `${note.id}/${nth}/${task.text}`, parent };
    });
    s = { shape, sinks: shape.length > 0 && sinkDone(note.body) !== note.body };
    shapes.set(note, s);
  }
  return s;
}

/** One note's tasks, in the note's order. */
export function noteEntries(note: Note, folders: Folder[]): Entry[] {
  const { shape, sinks } = shapeOf(note);
  if (!shape.length) return [];
  const info: NoteInfo = { id: note.id, title: note.title, folder: note.folder, hue: hueOf(note, folders), tags: parsed(note).tags, sinks };
  const out: Entry[] = [];
  for (const s of shape) out.push({ key: s.key, note: info, task: s.task, parent: s.parent < 0 ? null : out[s.parent] });
  return out;
}

/** Every task of the living notes. */
export const entriesOf = (notes: Note[], folders: Folder[]): Entry[] => notes.filter(alive).flatMap((n) => noteEntries(n, folders));

/** Everything a row draws, as text: two lists with the same signature draw the same screen. */
export const sign = (entries: Entry[]): string => JSON.stringify(entries, (k, v) => (k === "parent" ? ((v as Entry | null)?.key ?? null) : v));

/** A notebook's color: its own, else its nearest parent's. */
export const folderHue = (folders: Folder[], id: Id): Hue | null => hueOf({ color: null, folder: id } as Note, folders);

/** The tasks of the notes in one of `folderIds` (null: anywhere) that carry `tag` (null: any). */
export function filter(entries: Entry[], folderIds: Id[] | null, tag: string | null): Entry[] {
  const wanted = tag?.toLowerCase();
  return entries.filter(
    (e) =>
      (!folderIds || (e.note.folder !== null && folderIds.includes(e.note.folder))) &&
      (!wanted || e.note.tags.some((t) => t.toLowerCase() === wanted)),
  );
}

/** The tags of the notes that have tasks, by name. */
export function tagsOf(entries: Entry[]): string[] {
  const seen = new Map<string, string>();
  for (const e of entries) for (const t of e.note.tags) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** A subtask without a date of its own is due with the task it belongs to. */
export const dueOf = (e: Entry): string | null => e.task.due ?? (e.parent ? dueOf(e.parent) : null);

const cmp = <T extends number | string>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
const time = (due: string | null) => (due ? dueTime(due) : Infinity);
/** Notes by title; two with the same title still keep apart. */
const byNote = (a: NoteInfo, b: NoteInfo) =>
  a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true }) || cmp(a.id, b.id);

/** By due date, the dated ones first; then by note; then as the note has them. */
const order = (due: (e: Entry) => string | null) => (a: Entry, b: Entry) =>
  cmp(time(due(a)), time(due(b))) || byNote(a.note, b.note) || a.task.line - b.task.line;

/** The state a task is placed by: its own, unless it is being held where it was. */
export type Place = (e: Entry) => TaskState;
export const ownState: Place = (e) => e.task.state;

export type SectionId = DueBucket | "done";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "none", label: "No date" },
  { id: "done", label: "Done" },
];

export interface Row {
  entry: Entry;
  /** How far in it is drawn: under its task when that one is right above it, else 0. */
  depth: number;
}

/** The list by due date: each task under its heading, a subtask right under its task when both are due together. */
export function sections(entries: Entry[], now: number, place: Place = ownState): Record<SectionId, Row[]> {
  const out: Record<SectionId, Row[]> = { overdue: [], today: [], upcoming: [], none: [], done: [] };
  const where = new Map<Entry, SectionId>();
  for (const e of entries) where.set(e, place(e) === "done" ? "done" : dueBucket(dueOf(e), now));
  const depth = new Map<Entry, number>();
  for (const e of [...entries].sort(order(dueOf))) {
    const p = e.parent;
    const under = p !== null && depth.has(p) && where.get(p) === where.get(e) && dueOf(p) === dueOf(e);
    depth.set(e, under ? depth.get(p)! + 1 : 0);
    out[where.get(e)!].push({ entry: e, depth: depth.get(e)! });
  }
  return out;
}

/** The board: a column per state, each by its tasks' own due dates. */
export function columns(entries: Entry[], place: Place = ownState): Record<TaskState, Entry[]> {
  const out: Record<TaskState, Entry[]> = { todo: [], doing: [], done: [] };
  for (const e of [...entries].sort(order((x) => x.task.due))) out[place(e)].push(e);
  return out;
}

export interface Node {
  entry: Entry;
  children: Node[];
}

/** Tasks as a tree; one whose task is not among them stands under the nearest that is, or at the root. */
export function tree(entries: Entry[]): Node[] {
  const nodes = new Map(entries.map((e) => [e, { entry: e, children: [] } as Node]));
  const roots: Node[] = [];
  for (const node of nodes.values()) {
    let p = node.entry.parent;
    while (p && !nodes.has(p)) p = p.parent;
    (p ? nodes.get(p)!.children : roots).push(node);
  }
  return roots;
}

export interface Group {
  note: NoteInfo;
  nodes: Node[];
  done: number;
  total: number;
}

/** The list by note: each note with its tasks as the note has them; without `showDone`, the open ones. */
export function groups(entries: Entry[], showDone: boolean, place: Place = ownState): Group[] {
  const by = new Map<Id, Entry[]>();
  for (const e of entries) by.set(e.note.id, [...(by.get(e.note.id) ?? []), e]);
  return [...by.values()]
    .map((list) => ({
      note: list[0].note,
      nodes: tree(showDone ? list : list.filter((e) => place(e) !== "done")),
      done: list.filter((e) => e.task.state === "done").length,
      total: list.length,
    }))
    .filter((g) => g.nodes.length > 0)
    .sort((a, b) => byNote(a.note, b.note));
}

/** A click on the box: to do and done; with Shift, doing (and back). */
export const nextState = (state: TaskState, shift: boolean): TaskState =>
  shift ? (state === "doing" ? "todo" : "doing") : state === "done" ? "todo" : "done";

/** The column beside: -1 left, 1 right; null at the board's edge. */
export const stepState = (state: TaskState, dir: -1 | 1): TaskState | null => STATES[STATES.indexOf(state) + dir] ?? null;

/** What dropping a card on a column sets; null when it is already there or was dropped on nothing. */
export const dropState = (entry: Entry, column: TaskState | null): TaskState | null =>
  column && column !== entry.task.state ? column : null;

/** What dropping a task where another stands asks of `moveTask`; null unless they are siblings
 *  in one note, since a line moved elsewhere would change whose subtask it is. */
export function dropMove(active: Entry, over: Entry): { note: Id; from: number; to: number } | null {
  if (active.key === over.key || active.note.id !== over.note.id) return null;
  if (active.parent?.key !== over.parent?.key || active.task.indent !== over.task.indent) return null;
  return { note: active.note.id, from: active.task.line, to: over.task.line };
}
