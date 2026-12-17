/** Joplin's two exports. "Markdown + Front Matter" is a folder of Markdown files. "RAW" / JEX
 *  is one `.md` item per note, notebook, tag and resource, each ending in a block of `key: value`
 *  lines; an asset's `path` is `resources/<resource id>.<ext>`. */
import type { Attachment, Id, ImportSource, Note } from "../../core/types";
import { outsideCode } from "./code";
import { fromMarkdown } from "./fromMarkdown";
import {
  attachmentLink,
  clean,
  dateOf,
  dueMark,
  newNote,
  noteLink,
  notebooks,
  stem,
  tagNames,
  withTags,
  type Converted,
  type Skipped,
} from "./shared";

/** Joplin's `type_` of each item this import reads. */
const NOTE = "1";
const NOTEBOOK = "2";
const RESOURCE = "4";
const TAG = "5";
const NOTE_TAG = "6";

const RAW_RE = /(^|\n)type_: \d+\s*$/;
const REF_RE = /(!?)\[((?:\\.|[^[\]\\])*)\]\(:\/([0-9a-f]{32})(?:\s+"[^"\n]*")?\)/g;

interface Item {
  path: string;
  title: string;
  body: string;
  /** The metadata block. */
  is: Record<string, string>;
}

/** An item is its title, a blank line, its body, a blank line, and its metadata to the end. */
function item(path: string, raw: string): Item | null {
  const text = clean(raw).replace(/\n+$/, "");
  const cut = text.lastIndexOf("\n\n");
  const is: Record<string, string> = {};
  for (const line of text.slice(cut < 0 ? 0 : cut + 2).split("\n")) {
    const m = /^([a-z_]+): ?(.*)$/.exec(line);
    if (!m) return null;
    is[m[1]] = m[2];
  }
  if (!is.type_) return null;
  const head = cut < 0 ? "" : text.slice(0, cut);
  const end = head.indexOf("\n");
  return {
    path,
    title: end < 0 ? head : head.slice(0, end),
    body: end < 0 ? "" : head.slice(end).replace(/^\n+/, ""),
    is,
  };
}

function fromRaw(source: ImportSource, now: number): Converted {
  const skipped: Skipped[] = [];
  const items: Item[] = [];
  for (const file of [...source.files].sort((a, b) => a.path.localeCompare(b.path))) {
    const read = item(file.path, file.text);
    if (!read) skipped.push({ path: file.path, why: "Not a Joplin item: it does not end with Joplin's metadata" });
    else if (read.is.encryption_applied === "1") {
      skipped.push({ path: file.path, why: "Encrypted in Joplin: turn encryption off there and export again" });
    } else if (![NOTE, NOTEBOOK, RESOURCE, TAG, NOTE_TAG].includes(read.is.type_)) {
      skipped.push({ path: file.path, why: `Not a note, a notebook, a tag or an attachment (Joplin item of type ${read.is.type_})` });
    } else items.push(read);
  }
  const of = (type: string) => items.filter((i) => i.is.type_ === type);

  // notebooks, each under its parent whatever order the files came in
  const books = notebooks();
  const byId = new Map(of(NOTEBOOK).map((i) => [i.is.id, i]));
  const made = new Map<string, Id | null>();
  const notebook = (id: string): Id | null => {
    const found = byId.get(id);
    if (!found) return null;
    if (!made.has(id)) {
      made.set(id, null); // a notebook that is its own ancestor ends at the top instead of looping
      made.set(id, books.add(found.title, notebook(found.is.parent_id ?? "")));
    }
    return made.get(id) ?? null;
  };
  for (const i of [...byId.values()].sort((a, b) => a.title.localeCompare(b.title))) notebook(i.is.id);

  const tagTitle = new Map(of(TAG).map((i) => [i.is.id, i.title]));
  const tagsOfNote = new Map<string, string[]>();
  for (const pair of of(NOTE_TAG)) {
    const title = tagTitle.get(pair.is.tag_id);
    if (title) tagsOfNote.set(pair.is.note_id, [...(tagsOfNote.get(pair.is.note_id) ?? []), title]);
  }
  const attachments = new Map<string, Attachment>(source.assets.map((a) => [stem(a.path).toLowerCase(), a.attachment]));
  const titles = new Map(of(NOTE).map((i) => [i.is.id, i.title.trim() || "Untitled"]));

  const notes: Note[] = of(NOTE).map((i) => {
    const title = titles.get(i.is.id)!;
    let body = outsideCode(i.body, (text) => {
      const out = text.replace(REF_RE, (whole, _bang: string, label: string, id: string) => {
        const attachment = attachments.get(id);
        if (attachment) return attachmentLink(attachment, label);
        const to = titles.get(id);
        return to === undefined ? whole : noteLink(to, label);
      });
      // whatever still points into Joplin stays as written, and is said
      for (const m of out.matchAll(/:\/([0-9a-f]{32})/g)) {
        skipped.push({ path: i.path, why: `Points at something that did not come with the export: :/${m[1]}` });
      }
      return out;
    });
    if (i.is.is_todo === "1") {
      const due = Number(i.is.todo_due) > 0 ? ` ${dueMark(Number(i.is.todo_due))}` : "";
      const line = `- [${Number(i.is.todo_completed) > 0 ? "x" : " "}] ${title}${due}`;
      body = body.trim() ? `${line}\n\n${body}` : line;
    }
    return newNote(now, {
      folder: notebook(i.is.parent_id ?? ""),
      title,
      body: withTags(body, tagNames(tagsOfNote.get(i.is.id) ?? [], i.path, skipped)),
      // the dates the person sees in Joplin, when it wrote them apart from its own
      created: dateOf(i.is.user_created_time || i.is.created_time),
      updated: dateOf(i.is.user_updated_time || i.is.updated_time),
    });
  });
  return { folders: books.folders, notes, skipped };
}

export function fromJoplin(source: ImportSource, now: number): Converted {
  return source.files.some((f) => RAW_RE.test(f.text.replace(/\r/g, ""))) ? fromRaw(source, now) : fromMarkdown(source, now, true);
}
