/** File names that Windows, macOS and Linux all take, unique in their folder, for an export. */
import type { Attachment, ExportFile, Id } from "../../core/types";
import { key } from "./shared";

/** Windows keeps these names for devices, with any extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** `name` without what a file system refuses: `<>:"/\|?*` and control characters, a leading dot
 *  (a hidden file, and `..` walks out of the export's folder), a trailing dot or space, a
 *  device's name, more than `max` characters. */
export function safeName(name: string, max = 120): string {
  // oxlint-disable-next-line no-control-regex
  const clean = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/^\./, "_");
  const short = [...(RESERVED.test(clean) ? `_${clean}` : clean)].slice(0, Math.max(1, max)).join("");
  return short.replace(/[. ]+$/, "") || "Untitled";
}

/** The path of a new file in `dir`, numbered when the folder already has that name in any case. */
export function uniquePath(taken: Set<string>, dir: string, name: string, ext: string): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : ` ${n}`;
    const file = `${safeName(name, 120 - ext.length - suffix.length)}${suffix}${ext}`;
    const path = dir ? `${dir}/${file}` : file;
    if (!taken.has(key(path))) {
      taken.add(key(path));
      return path;
    }
  }
}

/** Gives each attachment one copy in the export, listed in `files` the first time it is asked for. */
export function copier(attachments: Attachment[], taken: Set<string>, files: ExportFile[]) {
  const byId = new Map(attachments.map((a) => [a.id, a]));
  const copies = new Map<Id, string>();
  /** The copy's path, in `dir` when this is its first use; `null` when there is no such attachment. */
  return (id: Id, dir: string): string | null => {
    const attachment = byId.get(id);
    if (!attachment) return null;
    let path = copies.get(id);
    if (!path) {
      const name = safeName(attachment.name || attachment.id);
      const ext = /.(\.[^. ]{1,10})$/.exec(name)?.[1] ?? "";
      path = uniquePath(taken, dir, name.slice(0, name.length - ext.length), ext);
      copies.set(id, path);
      files.push({ path, attachment: id });
    }
    return path;
  };
}

/** A path as a Markdown or an HTML link takes it. */
export const linkPath = (path: string) =>
  path
    .split("/")
    .map((part) => encodeURIComponent(part).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`))
    .join("/");
