/** Export: notes as Markdown files, one note as an HTML document, one note as text to copy. */
import { ATTACHMENT_RE, tagsOf } from "../../core/markdown";
import { folderPath } from "../../core/select";
import type { Attachment, ExportFile, Folder, Note } from "../../core/types";
import { copier, linkPath, safeName, uniquePath } from "./fileNames";

export { toHtml } from "./html";

/** JSON strings are YAML strings: what is written here is read back to the letter. */
function frontMatter(note: Note): string {
  const tags = tagsOf(note.body);
  const lines = [
    `title: ${JSON.stringify(note.title)}`,
    `created: ${new Date(note.created).toISOString()}`,
    `updated: ${new Date(note.updated).toISOString()}`,
  ];
  if (tags.length) lines.push(`tags: [${tags.map((tag) => JSON.stringify(tag)).join(", ")}]`);
  if (note.pinned) lines.push("pinned: true");
  return `---\n${lines.join("\n")}\n---\n\n`;
}

/** `to` as it is written from inside the folder `from`. */
function relative(from: string, to: string): string {
  const a = from ? from.split("/") : [];
  const b = to.split("/");
  let shared = 0;
  while (shared < a.length && shared < b.length - 1 && a[shared] === b[shared]) shared++;
  return [...a.slice(shared).map(() => ".."), ...b.slice(shared)].join("/");
}

/** One `.md` per note under its notebooks' path, and each attachment once, in the `attachments`
 *  folder beside the first note that uses it. Every note given is written: the caller chooses
 *  which (`alive`, a notebook, one note). */
export function toMarkdown(
  notes: Note[],
  folders: Folder[],
  attachments: Attachment[],
  options: { frontMatter: boolean },
): ExportFile[] {
  const files: ExportFile[] = [];
  const taken = new Set<string>();
  const copy = copier(attachments, taken, files);
  for (const note of notes) {
    const dir = folderPath(folders, note.folder)
      .map((name) => safeName(name))
      .join("/");
    const path = uniquePath(taken, dir, note.title, ".md");
    const body = note.body.replace(ATTACHMENT_RE, (whole, id: string) => {
      const copied = copy(id, dir ? `${dir}/attachments` : "attachments");
      return copied === null ? whole : linkPath(relative(dir, copied)); // no such attachment: the link stays
    });
    files.push({ path, text: `${options.frontMatter ? frontMatter(note) : ""}${body}\n` });
  }
  return files;
}

/** The note as Markdown with its title as a first heading, unless it already opens with it. */
export function copyText(note: Note): string {
  const heading = `# ${note.title.trim()}`;
  if (!note.title.trim() || note.body.trimStart().split("\n", 1)[0].trim() === heading) return note.body;
  return note.body.trim() ? `${heading}\n\n${note.body}` : heading;
}
