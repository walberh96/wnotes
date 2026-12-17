/** Turns what a Markdown source writes to point at files and notes (`![[embed.png|300]]`,
 *  `[[Note#Heading]]`, `![alt](path.png)`, `[text](Note.md)`) into attachments and `[[links]]`. */
import { LINK_RE } from "../../core/markdown";
import type { Attachment } from "../../core/types";
import { outsideCode } from "./code";
import { attachmentLink, baseName, join, key, noteLink, same, stem } from "./shared";

export interface Refs {
  /** The folder of the note being converted, as a path in the source. */
  dir: string;
  asset(ref: string, dir: string): Attachment | null;
  /** The title of the note `ref` points at; `null` when it is not a note. */
  note(ref: string, dir: string): string | null;
  /** A reference that stays as written because its file did not come. */
  miss(ref: string): void;
}

const WIKI_RE = new RegExp(`(!?)${LINK_RE.source}`, "g");
const MD_RE = /(!?)\[((?:\\.|[^[\]\\])*)\]\((<[^>\n]+>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g;
/** A name that ends like a file's, not like a note's. */
const FILE_RE = /\.[a-z][a-z0-9]{1,4}$/i;

function decode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // a stray `%` is part of the name
  }
}

export function rewriteRefs(body: string, refs: Refs): string {
  const wiki = (whole: string, bang: string, target: string, alias?: string): string => {
    // a link that names, to the letter, a note that came stays as it is: a title may hold a `#`
    if (!bang && same(refs.note(target, refs.dir) ?? "", target)) return whole;
    const name = target.split(/[#^]/)[0].trim();
    if (!name) return whole; // `[[#Heading]]` points inside its own note
    const asset = refs.asset(name, refs.dir);
    if (asset) return attachmentLink(asset, bang ? "" : alias); // an embed's `|300` is a size, not a name
    const written = name.replace(/\.(md|markdown)$/i, "");
    const title = refs.note(name, refs.dir);
    if (title === null && (bang || FILE_RE.test(written))) {
      refs.miss(name);
      return whole;
    }
    // a note that did not come keeps the name it was given, path and all: nothing says which part is its title
    return title === null ? noteLink(written, alias) : noteLink(title, alias ?? baseName(written));
  };
  const md = (whole: string, bang: string, label: string, dest: string): string => {
    const raw = (dest.startsWith("<") ? dest.slice(1, -1) : dest).split("#")[0];
    if (!raw || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) return whole; // a web address, a mail, an anchor
    const path = decode(raw);
    const asset = refs.asset(path, refs.dir);
    if (asset) return attachmentLink(asset, label);
    const title = bang ? null : refs.note(path, refs.dir);
    if (title !== null) return noteLink(title, label);
    refs.miss(path);
    return whole;
  };
  return outsideCode(body, (text) => text.replace(WIKI_RE, wiki).replace(MD_RE, md));
}

/** Finds the note a link points at: by its path, then by file name, title or alias anywhere.
 *  A Markdown file that did not come still has a title (`name` reads it from the file name),
 *  so a link to it is kept as a link by name. */
export function noteIndex(
  notes: { path: string; title: string; aliases?: string[] }[],
  name: (stem: string) => string = (s) => s,
) {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string>();
  const put = (map: Map<string, string>, k: string, title: string) => {
    if (!map.has(key(k))) map.set(key(k), title);
  };
  for (const n of notes) {
    put(byPath, n.path, n.title);
    put(byPath, n.path.replace(/\.[^./]+$/, ""), n.title);
  }
  // a real file name wins over a title, a title over an alias
  for (const n of notes) put(byName, stem(n.path), n.title);
  for (const n of notes) put(byName, n.title, n.title);
  for (const n of notes) for (const alias of n.aliases ?? []) put(byName, alias, n.title);
  return (ref: string, dir: string): string | null => {
    const bare = ref.replace(/\.(md|markdown)$/i, "");
    return (
      byPath.get(key(join(dir, ref))) ??
      byPath.get(key(join("", ref))) ??
      byName.get(key(bare)) ??
      byName.get(key(baseName(bare))) ??
      (bare === ref ? null : name(baseName(bare)))
    );
  };
}
