/** Search over the open vault: ranked, tolerant of typos and accents, with filters.
 *  `tag:x`, `in:folder`, `is:pinned|todo|done|daily|archived|trash|template`,
 *  `has:task|due|link|attachment`. Without `is:archived`, `is:trash` or `is:template`
 *  only living notes are searched. */
import MiniSearch from "minisearch";
import { attachmentsOf } from "./markdown";
import { descendantIds, parsed } from "./select";
import type { Folder, Id, Note } from "./types";

export interface Hit {
  id: Id;
  /** Higher is closer; 0 when the query was only filters. */
  score: number;
  /** The words of the note that matched, folded as `fold` does. */
  terms: string[];
}

export interface Query {
  text: string;
  tags: string[];
  folder: string | null;
  is: string[];
  has: string[];
}

/** Lower case, without accents: "Año" and "ano" are the same word to the search. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const FILTER_RE = /(?:^|\s)(tag|in|is|has):(?:"([^"]*)"|(\S+))/g;

export function parseQuery(input: string): Query {
  const q: Query = { text: "", tags: [], folder: null, is: [], has: [] };
  q.text = input
    .replace(FILTER_RE, (_, key: string, quoted?: string, bare?: string) => {
      const value = (quoted ?? bare ?? "").trim();
      if (!value) return " ";
      if (key === "tag") q.tags.push(value.replace(/^#/, ""));
      else if (key === "in") q.folder = value;
      else if (key === "is") q.is.push(value.toLowerCase());
      else q.has.push(value.toLowerCase());
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return q;
}

function passes(note: Note, q: Query, folders: Folder[]): boolean {
  const p = parsed(note);
  const want = (flag: string) => q.is.includes(flag);
  if (want("trash") ? note.deleted === null : note.deleted !== null) return false;
  if (!want("trash")) {
    if (want("archived") ? !note.archived : note.archived) return false;
    if (want("template") ? !note.template : note.template) return false;
  }
  if (want("pinned") && !note.pinned) return false;
  if (want("daily") && !note.daily) return false;
  if (want("todo") && !p.tasks.some((t) => t.state !== "done")) return false;
  if (want("done") && !(p.tasks.length && p.tasks.every((t) => t.state === "done"))) return false;
  if (q.has.includes("task") && !p.tasks.length) return false;
  if (q.has.includes("due") && !p.tasks.some((t) => t.due)) return false;
  if (q.has.includes("link") && !p.links.length) return false;
  if (q.has.includes("attachment") && !attachmentsOf(note.body).length) return false;
  for (const tag of q.tags) {
    const key = fold(tag);
    if (!p.tags.some((t) => fold(t) === key || fold(t).startsWith(`${key}/`))) return false;
  }
  if (q.folder) {
    const key = fold(q.folder);
    const roots = folders.filter((f) => fold(f.name) === key);
    const pool = roots.length ? roots : folders.filter((f) => fold(f.name).startsWith(key));
    const ids = new Set(pool.flatMap((f) => descendantIds(folders, f.id)));
    if (!note.folder || !ids.has(note.folder)) return false;
  }
  return true;
}

interface Doc {
  id: Id;
  title: string;
  body: string;
  tags: string;
}

export class SearchIndex {
  private index = new MiniSearch<Doc>({
    fields: ["title", "tags", "body"],
    processTerm: (term) => fold(term) || null,
    searchOptions: {
      prefix: true,
      fuzzy: (term) => (term.length > 3 ? 0.2 : false),
      boost: { title: 3, tags: 2 },
      combineWith: "AND",
    },
  });
  /** The revision of each note the index holds: a changed note is a new object. */
  private held = new Map<Id, Note>();

  /** Brings the index up to the notes given: only what changed is read again. */
  sync(notes: Note[]) {
    const seen = new Set<Id>();
    for (const note of notes) {
      seen.add(note.id);
      const before = this.held.get(note.id);
      if (before === note) continue;
      const doc: Doc = { id: note.id, title: note.title, body: note.body, tags: parsed(note).tags.join(" ") };
      if (before) this.index.replace(doc);
      else this.index.add(doc);
      this.held.set(note.id, note);
    }
    for (const id of [...this.held.keys()]) {
      if (!seen.has(id)) {
        this.index.discard(id);
        this.held.delete(id);
      }
    }
  }

  /** Best first. With only filters, newest first. */
  search(input: string, folders: Folder[]): Hit[] {
    const q = parseQuery(input);
    const ok = (id: Id) => {
      const note = this.held.get(id);
      return !!note && passes(note, q, folders);
    };
    if (!q.text) {
      const filtered = q.tags.length || q.folder || q.is.length || q.has.length;
      if (!filtered) return [];
      return [...this.held.values()]
        .filter((n) => passes(n, q, folders))
        .sort((a, b) => b.updated - a.updated)
        .map((n) => ({ id: n.id, score: 0, terms: [] }));
    }
    return this.index
      .search(q.text, { filter: (r) => ok(r.id as Id) })
      .map((r) => ({ id: r.id as Id, score: r.score, terms: r.terms }));
  }
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

/** The first place in `text` where one of the matched words is, with some words around it. */
export function snippet(text: string, terms: string[], radius = 48): Snippet | null {
  const wanted = terms.map(fold).filter(Boolean);
  if (!wanted.length) return null;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = fold(m[0]);
    if (!wanted.some((t) => word === t || word.startsWith(t))) continue;
    const start = m.index;
    const end = start + m[0].length;
    const from = Math.max(0, start - radius);
    const to = Math.min(text.length, end + radius);
    const clean = (s: string) => s.replace(/\s+/g, " ");
    return {
      before: (from > 0 ? "…" : "") + clean(text.slice(from, start)).replace(/^\S*\s/, from > 0 ? "" : "$&"),
      match: m[0],
      after: clean(text.slice(end, to)).replace(/\s\S*$/, to < text.length ? "" : "$&") + (to < text.length ? "…" : ""),
    };
  }
  return null;
}
