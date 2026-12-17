/** Reads the YAML front matter of a Markdown file without a YAML library: keys with a scalar,
 *  a `[flow, list]` or a list of `- items`, which is all the note apps write there. */

export type FrontMatter = Record<string, string | string[]>;

const BLOCK_RE = /^---[ \t]*\n(?:([\s\S]*?)\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const PAIR_RE = /^([^\s:#-][^:]*):(?:\s+(.*)|\s*)$/;

/** A scalar without its quotes, escapes read. */
function scalar(raw: string): string {
  const text = raw.trim();
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return String(JSON.parse(text));
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.length > 1 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  return text;
}

const flow = (text: string) =>
  (text.match(/\s*"(?:[^"\\]|\\.)*"\s*|\s*'(?:[^']|'')*'\s*|[^,]+/g) ?? []).map(scalar).filter(Boolean);

/** The keys (lower case) and the text after the block. No front matter: no keys, the text as it is. */
export function readFrontMatter(text: string): { data: FrontMatter; body: string } {
  const m = BLOCK_RE.exec(text);
  const lines = m?.[1]?.split("\n") ?? [];
  // a note may simply open with a rule: it is front matter only when every line reads as YAML
  if (!m || !lines.every((l) => !l.trim() || /^(\s|#|-(\s|$))/.test(l) || PAIR_RE.test(l))) {
    return { data: {}, body: text };
  }
  const data: FrontMatter = {};
  let last: string | null = null;
  for (const line of lines) {
    const pair = PAIR_RE.exec(line);
    if (pair) {
      last = scalar(pair[1]).toLowerCase();
      const value = (pair[2] ?? "").trim();
      data[last] = value.startsWith("[") && value.endsWith("]") ? flow(value.slice(1, -1)) : scalar(value);
    } else if (last !== null && /^\s*-(\s|$)/.test(line)) {
      const before = data[last];
      const items = Array.isArray(before) ? before : before ? [before] : [];
      data[last] = [...items, scalar(line.replace(/^\s*-\s*/, ""))].filter(Boolean);
    }
  }
  // the one blank line that sets the block apart is not the note's
  return { data, body: text.slice(m[0].length).replace(/^\n/, "") };
}

/** A value as a list: a YAML list, or a string cut at its commas. */
export const listOf = (value: string | string[] | undefined): string[] =>
  (Array.isArray(value) ? value : (value ?? "").split(",")).map((s) => s.trim()).filter(Boolean);

export const textOf = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
