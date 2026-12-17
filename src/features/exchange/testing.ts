/** For the tests of this folder: attachments to refer to, and a converted import as plain rows. */
import { tagsOf } from "../../core/markdown";
import { folderPath } from "../../core/select";
import type { Attachment, ImportSource, Note } from "../../core/types";
import type { Converted } from "./shared";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", pdf: "application/pdf", zip: "application/zip" };

/** Ids as the core makes them: `n` picks the last digits. */
export const blobId = (n: number) => `b10b0000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function attachment(n: number, name: string): Attachment {
  return { id: blobId(n), name, mime: MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream", size: 1, created: 0 };
}

/** A binary file of the source, stored by the core as the attachment `n`. */
export const asset = (path: string, n: number, name = path.split("/").pop()!): ImportSource["assets"][number] => ({
  path,
  attachment: attachment(n, name),
});

export interface Row {
  /** The notebooks from the top, joined with `/`; empty when the note is in none. */
  notebook: string;
  title: string;
  body: string;
  tags: string[];
  created: number;
  updated: number;
  pinned: boolean;
}

export const row = (note: Note, out: Pick<Converted, "folders">): Row => ({
  notebook: folderPath(out.folders, note.folder).join("/"),
  title: note.title,
  body: note.body,
  tags: tagsOf(note.body),
  created: note.created,
  updated: note.updated,
  pinned: note.pinned,
});

/** The note with that title: the tests name their notes apart. */
export function titled(out: Converted, title: string): Row {
  const note = out.notes.find((n) => n.title === title);
  if (!note) throw new Error(`no note titled "${title}": ${out.notes.map((n) => n.title).join(", ")}`);
  return row(note, out);
}

/** Every notebook as its path from the top with its place among its siblings, as they were made. */
export const notebooks = (out: Converted): [path: string, order: number][] =>
  out.folders.map((f) => [folderPath(out.folders, f.id).join("/"), f.order]);
