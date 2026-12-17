/** A folder of Markdown files, an Obsidian vault included, and Joplin's "Markdown + Front
 *  Matter" export, which is the same thing with Joplin's keys. */
import { TASK_RE } from "../../core/markdown";
import type { ImportSource } from "../../core/types";
import { proseLines } from "./code";
import { listOf, readFrontMatter, textOf, type FrontMatter } from "./frontMatter";
import { noteIndex, rewriteRefs } from "./refs";
import {
  assetIndex,
  clean,
  dateOf,
  dirName,
  dueMark,
  extOf,
  newNote,
  notebooks,
  stem,
  tagNames,
  withTags,
  type Converted,
  type Skipped,
} from "./shared";

const KNOWN = new Set(["title", "tags", "tag", "created", "updated", "date", "aliases", "alias", "pinned"]);
const JOPLIN_TODO = new Set(["completed?", "due"]);
/** Joplin writes a place on every note: 0 when the note has none. */
const JOPLIN_PLACE = new Set(["latitude", "longitude", "altitude"]);

const yes = (value: string | string[] | undefined) => /^(true|yes)$/i.test(textOf(value));

/** The front matter's keys that have nowhere to go here. */
function unread(data: FrontMatter, joplin: boolean): string[] {
  return Object.keys(data).filter((k) => {
    if (KNOWN.has(k)) return false;
    return !(joplin && (JOPLIN_TODO.has(k) || (JOPLIN_PLACE.has(k) && Number(textOf(data[k])) === 0)));
  });
}

/** Without a first `# Heading` that only repeats the title. */
function withoutTitle(body: string, title: string): string {
  const m = /^\s*#[ \t]+(.+?)[ \t]*(?:\n+|$)/.exec(body);
  return m && m[1].trim() === title.trim() ? body.slice(m[0].length) : body;
}

/** Obsidian's task lines as this app's: a box in an odd state is emptied, the Tasks plugin's
 *  due date becomes a due mark. `dropped` counts the tasks whose start or scheduled date was
 *  left out. */
function tasks(body: string): { body: string; dropped: number } {
  let dropped = 0;
  const out = proseLines(body, (line) => {
    const emptied = line.replace(/^(\s*\S+\s+)\[[^\]]\]/, "$1[ ]");
    const task = TASK_RE.test(line) ? line : TASK_RE.test(emptied) ? emptied : null;
    if (task === null) return line;
    // ⏳ scheduled, 🛫 start: a task here has only a due date
    const kept = task.replace(/\s*(?:\u{23F3}|\u{1F6EB})\u{FE0F}?\s*\d{4}-\d{2}-\d{2}/gu, "");
    if (kept !== task) dropped++;
    return kept.replace(/\u{1F4C5}\u{FE0F}?\s*(\d{4}-\d{2}-\d{2})/u, "@due($1)"); // 📅
  });
  return { body: out, dropped };
}

export function fromMarkdown(source: ImportSource, now: number, joplin = false): Converted {
  const skipped: Skipped[] = [];
  const books = notebooks();
  const asset = assetIndex(source.assets);

  // every file is read before any body is converted: a link needs the title of the note it points at
  const read: { path: string; title: string; aliases: string[]; data: FrontMatter; body: string }[] = [];
  for (const file of [...source.files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!["md", "markdown", "txt"].includes(extOf(file.path))) {
      skipped.push({ path: file.path, why: "Not a Markdown or text file" });
      continue;
    }
    const { data, body } = readFrontMatter(clean(file.text));
    read.push({
      path: file.path,
      title: textOf(data.title).trim() || stem(file.path),
      aliases: [...listOf(data.aliases), ...listOf(data.alias)],
      data,
      body: body.replace(/\n$/, ""), // a file's last line end is the file's, not the note's
    });
  }
  const note = noteIndex(read);

  const notes = read.map(({ path, title, data, body: raw }) => {
    const done = tasks(withoutTitle(raw, title));
    if (done.dropped) {
      const what = done.dropped === 1 ? "1 task" : `${done.dropped} tasks`;
      skipped.push({ path, why: `The start and scheduled dates of ${what} were left out: a task here has only a due date` });
    }
    let body = rewriteRefs(done.body, {
      dir: dirName(path),
      asset,
      note,
      miss: (ref) => skipped.push({ path, why: `Points at a file that was not imported: ${ref}` }),
    });
    if (joplin && data["completed?"] !== undefined) {
      const due = dateOf(textOf(data.due));
      const line = `- [${yes(data["completed?"]) ? "x" : " "}] ${title}${due === null ? "" : ` ${dueMark(due)}`}`;
      body = body.trim() ? `${line}\n\n${body}` : line;
    }
    body = withTags(body, tagNames([...listOf(data.tags), ...listOf(data.tag)], path, skipped));
    const extra = unread(data, joplin);
    if (extra.length) skipped.push({ path, why: `Properties not imported: ${extra.join(", ")}` });
    return newNote(now, {
      folder: books.at(dirName(path)),
      title,
      body,
      created: dateOf(textOf(data.created)) ?? dateOf(textOf(data.date)),
      updated: dateOf(textOf(data.updated)),
      pinned: yes(data.pinned),
    });
  });
  return { folders: books.folders, notes, skipped };
}
