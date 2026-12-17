/** Import: what the core read from another app, as the notebooks and notes to add. */
import { attachmentsOf } from "../../core/markdown";
import type { ImportSource } from "../../core/types";
import { fromEvernote } from "./fromEvernote";
import { fromJoplin } from "./fromJoplin";
import { fromMarkdown } from "./fromMarkdown";
import { fromNotion } from "./fromNotion";
import type { Converted } from "./shared";

const SOURCES: Record<ImportSource["kind"], (source: ImportSource, now: number) => Converted> = {
  markdown: fromMarkdown,
  notion: fromNotion,
  evernote: fromEvernote,
  joplin: fromJoplin,
};

/** The first hidden file or folder on the path (`.obsidian`, `.trash`, `.DS_Store`), if any. */
function hiddenAt(path: string): string | null {
  const parts = path.split("/");
  const at = parts.findIndex((part) => part.startsWith("."));
  return at < 0 ? null : parts.slice(0, at + 1).join("/");
}

/** Nothing is left out without a line in `skipped` that says what and why. */
export function convert(source: ImportSource, now: number): Converted {
  const hidden = new Map<string, number>();
  const seen = <T extends { path: string }>(entry: T): boolean => {
    const at = hiddenAt(entry.path);
    if (at === null) return true;
    hidden.set(at, (hidden.get(at) ?? 0) + (at === entry.path ? 0 : 1));
    return false;
  };
  const shown: ImportSource = { kind: source.kind, files: source.files.filter(seen), assets: source.assets.filter(seen) };

  const out = SOURCES[source.kind](shown, now);

  for (const [path, inside] of hidden) {
    const why = inside ? `A hidden folder: not imported (${inside} ${inside === 1 ? "file" : "files"})` : "A hidden file: not imported";
    out.skipped.push({ path, why });
  }
  // an asset is already stored in the vault: one that no note shows would sit there unseen
  const used = new Set(out.notes.flatMap((note) => attachmentsOf(note.body)));
  for (const asset of shown.assets) {
    if (!used.has(asset.attachment.id)) {
      out.skipped.push({ path: asset.path, why: `No note uses this file (${asset.attachment.name}): it is not attached anywhere` });
    }
  }
  return out;
}
