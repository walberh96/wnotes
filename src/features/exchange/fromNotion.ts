/** Notion's "Markdown & CSV" export: pages named `Title <32 hex chars>.md`, a page's subpages
 *  and files in a folder of the same name beside it. */
import type { ImportSource } from "../../core/types";
import { noteIndex, rewriteRefs } from "./refs";
import {
  assetIndex,
  clean,
  dateOf,
  dirName,
  extOf,
  newNote,
  notebooks,
  stem,
  tagNames,
  withTags,
  type Converted,
  type Skipped,
} from "./shared";

/** A file's or folder's name without the id Notion ends it with. */
const named = (name: string) => name.replace(/\s+[0-9a-f]{32}$/i, "");

interface Page {
  title: string;
  body: string;
  created: number | null;
  updated: number | null;
  tags: string[];
}

/** The page's title (its first heading) and the property lines Notion puts under it. */
function page(text: string, fallback: string): Page {
  const out: Page = { title: fallback, body: text.replace(/\n$/, ""), created: null, updated: null, tags: [] };
  const head = /^\s*#[ \t]+(.+?)[ \t]*(?:\n+|$)/.exec(out.body);
  if (head) {
    out.title = head[1];
    out.body = out.body.slice(head[0].length);
  }
  const lines = out.body.split("\n");
  const found: Pick<Page, "created" | "updated" | "tags"> = { created: null, updated: null, tags: [] };
  const kept: string[] = [];
  let end = 0;
  for (; end < lines.length; end++) {
    const m = /^([^:]{1,40}): (.*)$/.exec(lines[end]);
    if (!m) break;
    const name = m[1].trim().toLowerCase();
    const time = dateOf(m[2]);
    if (/^created( time)?$/.test(name) && time !== null) found.created = time;
    else if (/^(last edited( time)?|updated)$/.test(name) && time !== null) found.updated = time;
    else if (/^tags?$/.test(name)) found.tags.push(...m[2].split(","));
    else kept.push(lines[end]); // a property with no place here stays in the note as a line
  }
  // property lines are a block of their own: lines that run on into a paragraph are the page's text
  if (end < lines.length && lines[end].trim()) return out;
  const rest = lines.slice(end);
  while (!kept.length && rest.length && !rest[0].trim()) rest.shift();
  return { ...out, ...found, body: [...kept, ...rest].join("\n") };
}

export function fromNotion(source: ImportSource, now: number): Converted {
  const skipped: Skipped[] = [];
  const books = notebooks(named);
  const asset = assetIndex(source.assets);

  const read: (Page & { path: string })[] = [];
  for (const file of [...source.files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (extOf(file.path) === "csv") {
      skipped.push({ path: file.path, why: "A Notion database: its table is not imported, only the pages in it" });
    } else if (extOf(file.path) !== "md") {
      skipped.push({ path: file.path, why: "Not a Markdown file" });
    } else {
      read.push({ path: file.path, ...page(clean(file.text), named(stem(file.path))) });
    }
  }
  const note = noteIndex(read, named);

  const notes = read.map(({ path, title, body, created, updated, tags }) =>
    newNote(now, {
      folder: books.at(dirName(path)),
      title,
      body: withTags(
        rewriteRefs(body, {
          dir: dirName(path),
          asset,
          note,
          miss: (ref) => skipped.push({ path, why: `Points at a file that was not imported: ${ref}` }),
        }),
        tagNames(tags, path, skipped),
      ),
      created,
      updated,
    }),
  );
  return { folders: books.folders, notes, skipped };
}
