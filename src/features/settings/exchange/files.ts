/** The files of an export, in the format asked for. */
import { folderPath } from "../../../core/select";
import type { Attachment, ExportFile, Folder, Note } from "../../../core/types";
import { toHtml, toMarkdown } from "../../exchange/export";
import { linkPath, safeName, uniquePath } from "../../exchange/fileNames";
import { key } from "../../exchange/shared";

export type ExportFormat = "markdown-front" | "markdown" | "html";

export function exportFiles(notes: Note[], folders: Folder[], attachments: Attachment[], format: ExportFormat): ExportFile[] {
  if (format !== "html") return toMarkdown(notes, folders, attachments, { frontMatter: format === "markdown-front" });

  const files: ExportFile[] = [];
  const dirOf = (note: Note) =>
    folderPath(folders, note.folder)
      .map((name) => safeName(name))
      .join("/");
  // the notebooks' folders are taken, each with the ones above it: a note's own folder never
  // becomes one with a notebook's
  const taken = new Set<string>();
  for (const note of notes) {
    const parts = dirOf(note).split("/");
    parts.forEach((_, i) => taken.add(key(parts.slice(0, i + 1).join("/"))));
  }
  for (const note of notes) {
    const page = toHtml(note, attachments, { title: true });
    const dir = dirOf(note);
    // a page links to `attachments/…` beside itself: with a folder of its own, two notes'
    // files of one name never meet
    const home = page.files.length ? uniquePath(taken, dir, note.title, "") : dir;
    files.push({ path: uniquePath(taken, home, note.title, ".html"), text: page.html });
    for (const file of page.files) files.push({ ...file, path: `${home}/${file.path}` });
  }
  return files;
}

/** The note as the document that prints: its pictures point at the vault's own attachments,
 *  since nothing is copied beside it. */
export function printable(note: Note, attachments: Attachment[], urlOf: (id: string) => string): string {
  const page = toHtml(note, attachments, { title: true });
  let html = page.html;
  for (const file of page.files) {
    if (!("attachment" in file)) continue;
    const url = urlOf(file.attachment).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    // an attribute's value is the only place the page has the copy's path between quotes
    html = html.split(`"${linkPath(file.path)}"`).join(`"${url}"`);
  }
  return html;
}
