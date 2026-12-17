/** What is read from a note's Markdown: tasks, tags, links, attachments, the outline, counts.
 *  Nothing here is stored: the body is the only source. Lines inside a fenced code block, and
 *  inline code, never count. */

export type TaskState = "todo" | "doing" | "done";

export interface Task {
  /** The line's index in the body, from 0. */
  line: number;
  /** Columns of leading whitespace: a subtask is a task indented under another. */
  indent: number;
  state: TaskState;
  /** The task's words, without its due mark. */
  text: string;
  /** `YYYY-MM-DD` or `YYYY-MM-DD HH:MM`. */
  due: string | null;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export interface NoteLink {
  title: string;
  alias: string | null;
}

/** The syntax, in one place: the editor decorates with the same expressions. */
export const TASK_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+\[( |x|X|\/)\]\s+(.*)$/;
export const DUE_RE = /@due\((\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?\)/;
export const TAG_RE = /(^|[\s(>])#(\p{L}[\p{L}\p{N}_/-]*)/gu;
export const LINK_RE = /\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/g;
export const ATTACHMENT_RE = /wn-blob:([0-9a-fA-F-]{8,})/g;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;

const MARK: Record<TaskState, string> = { todo: " ", doing: "/", done: "x" };
const STATE: Record<string, TaskState> = { " ": "todo", "/": "doing", x: "done", X: "done" };

/** Each line with whether it is code, and inline code blanked so offsets stay true. */
function prose(body: string): { text: string; code: boolean }[] {
  let fence: string | null = null;
  return body.split("\n").map((raw) => {
    const m = FENCE_RE.exec(raw);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
      return { text: raw, code: true };
    }
    if (m) {
      fence = m[1];
      return { text: raw, code: true };
    }
    return { text: raw.replace(/`[^`\n]*`/g, (s) => " ".repeat(s.length)), code: false };
  });
}

export function tasksOf(body: string): Task[] {
  const out: Task[] = [];
  prose(body).forEach(({ text, code }, line) => {
    if (code) return;
    const m = TASK_RE.exec(text);
    if (!m) return;
    const due = DUE_RE.exec(m[3]);
    out.push({
      line,
      indent: m[1].replace(/\t/g, "    ").length,
      state: STATE[m[2]],
      text: m[3].replace(DUE_RE, "").replace(/\s+/g, " ").trim(),
      due: due ? (due[2] ? `${due[1]} ${due[2]}` : due[1]) : null,
    });
  });
  return out;
}

function editLine(body: string, line: number, edit: (text: string) => string): string {
  const lines = body.split("\n");
  if (line < 0 || line >= lines.length) return body;
  lines[line] = edit(lines[line]);
  return lines.join("\n");
}

export function setTaskState(body: string, line: number, state: TaskState): string {
  return editLine(body, line, (text) =>
    TASK_RE.test(text) ? text.replace(/\[( |x|X|\/)\]/, `[${MARK[state]}]`) : text,
  );
}

/** `null` takes the due mark off. */
export function setTaskDue(body: string, line: number, due: string | null): string {
  return editLine(body, line, (text) => {
    if (!TASK_RE.test(text)) return text;
    const bare = text.replace(DUE_RE, "").replace(/[ \t]+$/, "");
    return due ? `${bare} @due(${due})` : bare;
  });
}

/** The lines of a list item: itself and everything indented deeper right under it. */
function itemEnd(lines: string[], start: number): number {
  const indent = /^\s*/.exec(lines[start])![0].length;
  let end = start + 1;
  while (end < lines.length && lines[end].trim() !== "" && /^\s*/.exec(lines[end])![0].length > indent) end++;
  return end;
}

/** Moves the task at `from`, with its subtasks, to sit where the task at `to` is. */
export function moveTask(body: string, from: number, to: number): string {
  const lines = body.split("\n");
  if (from === to || !TASK_RE.test(lines[from] ?? "") || !TASK_RE.test(lines[to] ?? "")) return body;
  const end = itemEnd(lines, from);
  if (to > from && to < end) return body; // into its own subtasks
  const moved = lines.splice(from, end - from);
  const at = to > from ? itemEnd(lines, to - moved.length) : to;
  lines.splice(at, 0, ...moved);
  return lines.join("\n");
}

/** In every run of sibling tasks, the done ones go last, each keeping its subtasks. */
export function sinkDone(body: string): string {
  const lines = body.split("\n");
  const code = prose(body).map((l) => l.code);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = code[i] ? null : TASK_RE.exec(lines[i]);
    if (!m) {
      out.push(lines[i++]);
      continue;
    }
    const indent = m[1].length;
    const open: string[][] = [];
    const done: string[][] = [];
    while (i < lines.length && !code[i]) {
      const t = TASK_RE.exec(lines[i]);
      if (!t || t[1].length !== indent) break;
      const end = itemEnd(lines, i);
      (STATE[t[2]] === "done" ? done : open).push(lines.slice(i, end));
      i = end;
    }
    out.push(...open.flat(), ...done.flat());
  }
  return out.join("\n");
}

/** Without the `#`, each once, as first written. */
export function tagsOf(body: string): string[] {
  const seen = new Map<string, string>();
  for (const { text, code } of prose(body)) {
    if (code) continue;
    for (const m of text.matchAll(TAG_RE)) {
      const key = m[2].toLowerCase();
      if (!seen.has(key)) seen.set(key, m[2]);
    }
  }
  return [...seen.values()];
}

export function linksOf(body: string): NoteLink[] {
  const out: NoteLink[] = [];
  for (const { text, code } of prose(body)) {
    if (code) continue;
    for (const m of text.matchAll(LINK_RE)) out.push({ title: m[1].trim(), alias: m[2]?.trim() ?? null });
  }
  return out;
}

/** Points every link to `from` at `to`, keeping each link's shown text. */
export function renameLinks(body: string, from: string, to: string): string {
  const key = from.trim().toLowerCase();
  return body.replace(LINK_RE, (whole, title: string, alias?: string) =>
    title.trim().toLowerCase() === key ? `[[${to}${alias ? `|${alias}` : ""}]]` : whole,
  );
}

export function attachmentsOf(body: string): string[] {
  return [...new Set([...body.matchAll(ATTACHMENT_RE)].map((m) => m[1]))];
}

export function outlineOf(body: string): Heading[] {
  const out: Heading[] = [];
  prose(body).forEach(({ text, code }, line) => {
    const m = code ? null : HEADING_RE.exec(text);
    if (m) out.push({ level: m[1].length, text: plain(m[2]), line });
  });
  return out;
}

/** A line's words without its Markdown marks. */
function plain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(LINK_RE, (_, title: string, alias?: string) => alias ?? title)
    .replace(DUE_RE, "")
    .replace(/^\s*(?:#{1,6}\s+|>\s?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX/]\]\s+)?)/, "")
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The first words of the note, for a card or a row. */
export function excerptOf(body: string, max = 180): string {
  let out = "";
  for (const { text, code } of prose(body)) {
    if (code || FENCE_RE.test(text)) continue;
    const words = plain(text);
    if (!words) continue;
    out = out ? `${out} ${words}` : words;
    if (out.length >= max) break;
  }
  return out.length > max ? `${out.slice(0, max).trimEnd()}…` : out;
}

export interface Stats {
  words: number;
  chars: number;
  /** Minutes to read, at 220 words a minute; 0 for an empty note. */
  minutes: number;
}

export function statsOf(body: string): Stats {
  const words = (body.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
  return { words, chars: [...body].length, minutes: words ? Math.max(1, Math.round(words / 220)) : 0 };
}

export function progressOf(tasks: Task[]): { done: number; total: number } {
  return { done: tasks.filter((t) => t.state === "done").length, total: tasks.length };
}
