/** An Evernote export (`.enex`): one note per `<note>`, and all the notes of a file in one
 *  notebook named after the file. An asset's `path` is its resource's MD5 hash in hex. */
import type { ImportSource, Note } from "../../core/types";
import { enmlToMarkdown } from "./enml";
import { newNote, notebooks, stem, tagNames, withTags, type Converted, type Skipped } from "./shared";

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The text of each child of `el` with that tag. */
const children = (el: Element, tag: string) =>
  [...el.children].filter((c) => c.localName === tag).map((c) => c.textContent ?? "");

/** `20260110T093000Z` as a time. */
function time(stamp = ""): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp.trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

export function fromEvernote(source: ImportSource, now: number): Converted {
  const skipped: Skipped[] = [];
  const books = notebooks();
  const media = new Map(source.assets.map((a) => [a.path.toLowerCase(), a.attachment]));
  const notes: Note[] = [];
  for (const file of source.files) {
    const xml = file.text
      // the files themselves came as assets: their base64 would only weigh on the parser
      .replace(/<resource>[\s\S]*?<\/resource>/g, "")
      // the same text, escaped instead of in CDATA: not every XML parser reads CDATA
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) => escapeXml(text));
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const items = [...doc.getElementsByTagName("note")];
    if (doc.getElementsByTagName("parsererror").length) {
      const read = items.length ? `only the ${items.length} notes before the damage were read` : "nothing could be read";
      skipped.push({ path: file.path, why: `Not a whole Evernote export: ${read}` });
    } else if (!items.length) {
      skipped.push({ path: file.path, why: "No notes in this file" });
    }
    if (!items.length) continue;
    const folder = books.add(stem(file.path), null);
    for (const item of items) {
      const title = children(item, "title")[0]?.trim() || "Untitled";
      const where = `${file.path} › ${title}`;
      const body = enmlToMarkdown(children(item, "content")[0] ?? "", {
        media: (hash) => media.get(hash) ?? null,
        miss: (why) => skipped.push({ path: where, why }),
      });
      notes.push(
        newNote(now, {
          folder,
          title,
          body: withTags(body, tagNames(children(item, "tag"), where, skipped)),
          created: time(children(item, "created")[0]),
          updated: time(children(item, "updated")[0]),
        }),
      );
    }
  }
  return { folders: books.folders, notes, skipped };
}
