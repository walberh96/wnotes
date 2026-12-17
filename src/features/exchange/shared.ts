/** What every source needs: new notes and notebooks, paths, tags, and the files a note refers to. */
import { tagsOf } from "../../core/markdown";
import { dayOf } from "../../core/select";
import type { Attachment, Folder, Id, ImportSource, Note } from "../../core/types";

export interface Skipped {
  path: string;
  /** Why it did not come in, for the person to read. */
  why: string;
}

export interface Converted {
  folders: Folder[];
  notes: Note[];
  skipped: Skipped[];
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const dirName = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const extOf = (path: string) => /[^/.]\.([^./]+)$/.exec(path)?.[1].toLowerCase() ?? "";
/** The file's name without its extension. */
export const stem = (path: string) => baseName(path).replace(/(.)\.[^.]+$/, "$1");

/** Names compare as file systems that ignore case do; macOS also hands accents decomposed. */
export const key = (text: string) => text.normalize("NFC").toLowerCase();
export const same = (a: string, b: string) => key(a.trim()) === key(b.trim());

/** `rel` as seen from the folder `dir`, with `.` and `..` worked out. */
export function join(dir: string, rel: string): string {
  const out: string[] = [];
  for (const part of `${dir}/${rel}`.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

/** A file's text as the converters expect it: no byte-order mark, `\n` line ends. */
export const clean = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

export function newNote(
  now: number,
  fields: { folder: Id | null; title: string; body: string; created?: number | null; updated?: number | null; pinned?: boolean },
): Note {
  const created = fields.created ?? fields.updated ?? now;
  return {
    id: crypto.randomUUID(),
    folder: fields.folder,
    title: fields.title.trim() || "Untitled",
    body: fields.body,
    icon: null,
    color: null,
    pinned: fields.pinned ?? false,
    archived: false,
    template: false,
    daily: null,
    created,
    updated: fields.updated ?? created,
    deleted: null,
  };
}

/** The notebooks an import makes. `rename` turns a folder's name on disk into the notebook's. */
export function notebooks(rename: (name: string) => string = (name) => name) {
  const folders: Folder[] = [];
  const byDir = new Map<string, Id>();
  const add = (name: string, parent: Id | null): Id => {
    const id = crypto.randomUUID();
    const order = folders.filter((f) => f.parent === parent).length;
    folders.push({ id, name: name.trim() || "Untitled", parent, order, icon: null, color: null });
    return id;
  };
  /** The notebook of a folder path, made with its parents the first time it is asked for. */
  const at = (dir: string): Id | null => {
    if (!dir) return null;
    let id = byDir.get(dir);
    if (!id) byDir.set(dir, (id = add(rename(baseName(dir)), at(dirName(dir)))));
    return id;
  };
  return { folders, add, at };
}

/** `2026-12-01`, `2026-12-01 10:00` or any ISO form as a time; `null` when it is not a date. */
export function dateOf(value: string | undefined): number | null {
  if (!value) return null;
  const text = value.trim();
  // a bare day is that day here, not midnight in Greenwich (the evening before, west of it)
  const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00` : text.replace(/^(\d{4}-\d{2}-\d{2}) +/, "$1T"));
  return Number.isNaN(time) ? null : time;
}

/** A time as a task's due mark, in the computer's own time like every due date. */
export function dueMark(time: number): string {
  const d = new Date(time);
  const two = (n: number) => String(n).padStart(2, "0");
  return `@due(${dayOf(time)} ${two(d.getHours())}:${two(d.getMinutes())})`;
}

/** The tag as it is written here, or `null` when it cannot be one. `tagsOf` is the judge. */
export function tagName(raw: string): string | null {
  const name = raw.trim().replace(/^#/, "").replace(/\s+/g, "-");
  return tagsOf(`#${name}`)[0] === name ? name : null;
}

/** The tags of a source as tag names; the ones that cannot be written are reported. */
export function tagNames(raw: string[], path: string, skipped: Skipped[]): string[] {
  const out: string[] = [];
  for (const tag of raw) {
    const name = tagName(tag);
    if (name) out.push(name);
    else if (tag.trim()) {
      skipped.push({ path, why: `The tag "${tag.trim()}" was not kept: a tag starts with a letter and has only letters, digits, "-", "_" and "/"` });
    }
  }
  return out;
}

/** The body with a last line of `#tags` for the ones it does not already carry. */
export function withTags(body: string, tags: string[]): string {
  const have = new Set(tagsOf(body).map(key));
  const line: string[] = [];
  for (const tag of tags) {
    if (have.has(key(tag))) continue;
    have.add(key(tag));
    line.push(`#${tag}`);
  }
  if (!line.length) return body;
  return body.trim() ? `${body.replace(/\s+$/, "")}\n\n${line.join(" ")}` : line.join(" ");
}

export const isImage = (a: Attachment) => a.mime.startsWith("image/");

/** The attachment as a note writes it. `label` is Markdown already; a name is plain text. */
export const attachmentLink = (a: Attachment, label = "") =>
  `${isImage(a) ? "!" : ""}[${label.trim() || a.name.replace(/[[\]\\]/g, "\\$&")}](wn-blob:${a.id})`;

/** A link to a note, showing `label` when it says something other than the title. */
export const noteLink = (title: string, label = "") =>
  `[[${title}${label.trim() && !same(label, title) && !/[[\]]/.test(label) ? `|${label.trim()}` : ""}]]`;

/** Finds the asset a note refers to: by its path from the note's folder, from the top, or,
 *  when only a file name was written, by name anywhere (the shortest path wins, as Obsidian does). */
export function assetIndex(assets: ImportSource["assets"]) {
  const byPath = new Map(assets.map((a) => [key(a.path), a.attachment]));
  const byName = new Map<string, Attachment>();
  for (const a of [...assets].sort((x, y) => x.path.length - y.path.length)) {
    if (!byName.has(key(baseName(a.path)))) byName.set(key(baseName(a.path)), a.attachment);
  }
  return (ref: string, dir: string): Attachment | null =>
    byPath.get(key(join(dir, ref))) ??
    byPath.get(key(join("", ref))) ??
    (ref.includes("/") ? undefined : byName.get(key(ref))) ??
    null;
}
