/** The text transformations behind the shortcuts, the toolbar, the slash menu and `EditorHandle.run`.
 *  Each takes a state and returns the transaction to dispatch (or null when it does not apply), so
 *  they are tested without a browser. */
import { indentLess, indentMore } from "@codemirror/commands";
import { Annotation, type ChangeSpec, EditorSelection, type EditorState, type Line, Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import { TASK_RE, tasksOf, setTaskState, type TaskState } from "../../core/markdown";
import type { EditorCommand } from "../types";
import type { CalloutKind } from "./callouts";
import { isoDate } from "./due";
import { isProse } from "./host";

/** A change the shell made: it is not reported back through onChange. */
export const external = Annotation.define<boolean>();

/** `text` as lines that keep their line break: joined again they are the text. */
const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
/** Past this many line pairs the changed part is replaced as one piece instead of compared. */
const DIFF_LIMIT = 400_000;

/** The changes that turn the document into `body`, line by line: what did not change is not
 *  touched, so the caret, the selection and the undo history of the person's own edits survive. */
export function replaceSpec(state: EditorState, body: string): TransactionSpec {
  const a = linesOf(state.doc.toString());
  const b = linesOf(body);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  const changes: { from: number; to: number; insert: string }[] = [];
  let pos = 0;
  for (let i = 0; i < head; i++) pos += a[i].length;
  let open: { from: number; to: number; insert: string } | null = null;
  const hunk = () => (open ??= { from: pos, to: pos, insert: "" });
  const close = () => {
    if (!open) return;
    // inside a changed piece, only the characters that differ: a caret elsewhere in the line stays
    const old = state.doc.sliceString(open.from, open.to);
    const max = Math.min(old.length, open.insert.length);
    let same = 0;
    while (same < max && old.charCodeAt(same) === open.insert.charCodeAt(same)) same++;
    let end = 0;
    while (end < max - same && old.charCodeAt(old.length - 1 - end) === open.insert.charCodeAt(open.insert.length - 1 - end)) end++;
    changes.push({ from: open.from + same, to: open.to - end, insert: open.insert.slice(same, open.insert.length - end) });
    open = null;
  };
  if (n * m > DIFF_LIMIT) {
    hunk().insert = b.slice(head, head + m).join("");
    for (let i = 0; i < n; i++) open!.to += a[head + i].length;
  } else {
    // the longest run of lines both texts share, from the end backwards
    const width = m + 1;
    const shared = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        shared[i * width + j] =
          a[head + i] === b[head + j] ? shared[(i + 1) * width + j + 1] + 1 : Math.max(shared[(i + 1) * width + j], shared[i * width + j + 1]);
    for (let i = 0, j = 0; i < n || j < m; ) {
      if (i < n && j < m && a[head + i] === b[head + j]) {
        close();
        pos += a[head + i].length;
        i++;
        j++;
      } else if (j < m && (i === n || shared[i * width + j + 1] >= shared[(i + 1) * width + j])) hunk().insert += b[head + j++];
      else {
        hunk().to += a[head + i].length;
        pos += a[head + i++].length;
      }
    }
  }
  close();
  return { changes, annotations: [external.of(true), Transaction.addToHistory.of(false)] };
}

const FORMAT = { userEvent: "input.format", scrollIntoView: true };

/* ── inline ──────────────────────────────────────────────────────────────── */

/** Wraps the selection in `mark` (`**`, `*`, `~~`, `` ` ``, `==`), or unwraps it when it already is. */
export function toggleInline(state: EditorState, mark: string): TransactionSpec {
  const size = mark.length;
  const ch = mark[0];
  const runBefore = (pos: number) => {
    let n = 0;
    while (state.sliceDoc(pos - n - 1, pos - n) === ch) n++;
    return n;
  };
  const runAfter = (pos: number) => {
    let n = 0;
    while (state.sliceDoc(pos + n, pos + n + 1) === ch) n++;
    return n;
  };
  // `*` and `**` share a character: a run of one or three holds an italic, of two or three a bold
  const has = (run: number) => (ch === "*" ? (size === 1 ? run % 2 === 1 : run >= 2) : run >= size);

  return {
    ...state.changeByRange((range) => {
      if (range.empty) {
        const at = range.from;
        const before = state.sliceDoc(at - size, at) === mark;
        const after = state.sliceDoc(at, at + size) === mark;
        // inside an empty pair: take it away; before closing marks: step over them
        if (before && after) return { changes: { from: at - size, to: at + size }, range: EditorSelection.cursor(at - size) };
        if (after) return { range: EditorSelection.cursor(at + size) };
        return { changes: { from: at, insert: mark + mark }, range: EditorSelection.cursor(at + size) };
      }
      // marks do not work around spaces: `** bold **` is not bold
      const text = state.sliceDoc(range.from, range.to);
      const from = range.from + text.length - text.trimStart().length;
      const to = range.to - (text.length - text.trimEnd().length);
      if (from >= to) return { range };
      if (to - from >= 2 * size && has(Math.min(runAfter(from), runBefore(to))))
        return {
          changes: [
            { from, to: from + size },
            { from: to - size, to },
          ],
          range: EditorSelection.range(from, to - 2 * size),
        };
      if (has(Math.min(runBefore(from), runAfter(to))))
        return {
          changes: [
            { from: from - size, to: from },
            { from: to, to: to + size },
          ],
          range: EditorSelection.range(from - size, to - size),
        };
      return {
        changes: [
          { from, insert: mark },
          { from: to, insert: mark },
        ],
        range: EditorSelection.range(from + size, to + size),
      };
    }),
    ...FORMAT,
  };
}

/** `[selection](|)`; a selected address becomes the link's target instead. */
export function insertLink(state: EditorState): TransactionSpec {
  return {
    ...state.changeByRange((range) => {
      const text = state.sliceDoc(range.from, range.to);
      if (/^(?:https?:\/\/|www\.)\S+$/.test(text))
        return { changes: { from: range.from, to: range.to, insert: `[](${text})` }, range: EditorSelection.cursor(range.from + 1) };
      return {
        changes: [
          { from: range.from, insert: "[" },
          { from: range.to, insert: "]()" },
        ],
        range: EditorSelection.cursor(range.empty ? range.from + 1 : range.to + 3),
      };
    }),
    ...FORMAT,
  };
}

/* ── blocks ──────────────────────────────────────────────────────────────── */

export type Block = "h1" | "h2" | "h3" | "bullet" | "numbered" | "task" | "quote";
const BLOCK_RE = /^([ \t]*)(?:(#{1,6})[ \t]+|(>)[ \t]?|(?:[-*+]|(\d+)[.)])[ \t]+)?/;
const PREFIX: Record<Block, string> = { h1: "# ", h2: "## ", h3: "### ", bullet: "- ", numbered: "1. ", task: "- [ ] ", quote: "> " };

/** What a line is, and the column where its own words start. */
export function blockOf(line: string): { indent: number; kind: Block | "text" | "other"; text: number } {
  const task = TASK_RE.exec(line);
  if (task) return { indent: task[1].length, kind: "task", text: line.length - task[3].length };
  const m = BLOCK_RE.exec(line)!;
  const kind = m[2]
    ? m[2].length <= 3
      ? (`h${m[2].length}` as Block)
      : "other"
    : m[3]
      ? "quote"
      : m[4]
        ? "numbered"
        : m[0].length > m[1].length
          ? "bullet"
          : "text";
  return { indent: m[1].length, kind, text: m[0].length };
}

function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>();
  for (const range of state.selection.ranges)
    for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n++) lines.set(n, state.doc.line(n));
  const all = [...lines.values()];
  // in a selection of several lines the blank ones stay blank
  return all.length > 1 ? all.filter((line) => line.text.trim()) : all;
}

/** Turns the selected lines into `kind`, whatever they were; back into plain text when they all are it already. */
export function setBlock(state: EditorState, kind: Block): TransactionSpec {
  const lines = selectedLines(state);
  const undo = lines.length > 0 && lines.every((line) => blockOf(line.text).kind === kind);
  const changes: ChangeSpec[] = lines.map((line, i) => {
    const block = blockOf(line.text);
    const prefix = undo ? "" : kind === "numbered" ? `${i + 1}. ` : PREFIX[kind];
    return { from: line.from + block.indent, to: line.from + block.text, insert: prefix };
  });
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1), ...FORMAT };
}

/** Puts `text` on lines of its own at the caret, a blank line apart from what is written above. */
export function insertBlock(state: EditorState, text: string, select?: [number, number]): TransactionSpec {
  const line = state.doc.lineAt(state.selection.main.head);
  const empty = !line.text.trim();
  const above = line.number > 1 ? state.doc.line(line.number - 1).text.trim() : "";
  const below = line.number < state.doc.lines ? state.doc.line(line.number + 1).text.trim() : "";
  const lead = empty ? (above ? "\n" : "") : "\n\n";
  const from = empty ? line.from : line.to;
  const at = from + lead.length;
  const [a, b] = select ?? [text.length, text.length];
  return {
    changes: { from, to: line.to, insert: lead + text + (below ? "\n" : "") },
    selection: { anchor: at + a, head: at + b },
    ...FORMAT,
  };
}

/** The selected lines inside a fence, or an empty fence with the caret in it. */
export function insertCodeBlock(state: EditorState): TransactionSpec {
  const { main } = state.selection;
  if (main.empty) return insertBlock(state, "```\n\n```", [4, 4]);
  const from = state.doc.lineAt(main.from).from;
  const to = state.doc.lineAt(main.to).to;
  return {
    changes: [
      { from, insert: "```\n" },
      { from: to, insert: "\n```" },
    ],
    selection: { anchor: from + 3 },
    ...FORMAT,
  };
}

export const insertTable = (state: EditorState) =>
  insertBlock(state, "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |", [2, 10]);
export const insertDivider = (state: EditorState) => insertBlock(state, "---\n");
export const insertCallout = (state: EditorState, kind: CalloutKind = "note") => insertBlock(state, `> [!${kind}] `);
export const insertMath = (state: EditorState) => insertBlock(state, "$$\n\n$$", [3, 3]);
export const insertDiagram = (state: EditorState) => insertBlock(state, "```mermaid\nflowchart LR\n  A --> B\n```", [11, 33]);
export const insertDate = (state: EditorState, now = new Date()): TransactionSpec => ({
  ...state.replaceSelection(isoDate(now)),
  ...FORMAT,
});
/** A template's body: on its own lines when it has several, in the text when it is a phrase. */
export const insertTemplate = (state: EditorState, body: string): TransactionSpec =>
  body.includes("\n") ? insertBlock(state, body.replace(/\n+$/, "")) : { ...state.replaceSelection(body), ...FORMAT };

/* ── lists ───────────────────────────────────────────────────────────────── */

const ITEM_RE = /^((?:[ \t]*>[ \t]?)*)([ \t]*)(?:([-*+])|(\d+)([.)]))([ \t]+)/;
const QUOTE_RE = /^((?:[ \t]*>[ \t]?)+)(.*)$/;
const INDENT = "    ";

interface Item {
  quote: string;
  indent: string;
  /** The marker with its space, and the checkbox when it is a task: what a new item repeats. */
  marker: string;
  number: number | null;
  /** The column where the item's words start. */
  text: number;
}

function itemOf(line: string): Item | null {
  const m = ITEM_RE.exec(line);
  if (!m) return null;
  const task = TASK_RE.exec(line.slice(m[1].length));
  const text = task ? line.length - task[3].length : m[0].length;
  const number = m[4] ? Number(m[4]) : null;
  const marker = `${m[3] ?? `${number! + 1}${m[5]}`}${m[6]}${task ? "[ ] " : ""}`;
  return { quote: m[1], indent: m[2], marker, number, text };
}

/** After an ordered item was added or removed, its later siblings count on from it. */
function renumber(state: EditorState, after: Line, item: Item, next: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (let n = after.number + 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const m = ITEM_RE.exec(line.text);
    const deeper = /^[ \t]*/.exec(line.text.slice(item.quote.length))![0].length > item.indent.length;
    if (m && m[1] === item.quote && m[2] === item.indent && m[4]) {
      const from = line.from + m[1].length + m[2].length;
      if (Number(m[4]) !== next) changes.push({ from, to: from + m[4].length, insert: String(next) });
      next++;
    } else if (!line.text.trim() || !deeper) break;
  }
  return changes;
}

/** Ends a list or a quote on its empty last line: the marker goes, and a blank line is left above
 *  the caret, without which what is typed next would still belong to the list. */
function leave(state: EditorState, line: Line, from: number): TransactionSpec {
  const above = line.number > 1 && state.doc.line(line.number - 1).text.trim() !== "";
  const insert = above && from === line.from ? "\n" : "";
  return { changes: { from, to: line.to, insert }, selection: { anchor: from + insert.length }, userEvent: "input", scrollIntoView: true };
}

/** Enter in a list or a quote: the next item, or the end of the list on an empty one. */
export function continueMarkup(state: EditorState): TransactionSpec | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(main.head);
  if (!isProse(state, line.from)) return null;
  const col = main.head - line.from;
  const item = itemOf(line.text);
  if (item) {
    if (col < item.text) return null;
    if (!line.text.slice(item.text).trim()) {
      // an empty item ends the list: a nested one steps out a level first
      if (item.indent) return indentItems(state, -1);
      return leave(state, line, line.from + item.quote.length);
    }
    const insert = `\n${item.quote}${item.indent}${item.marker}`;
    const numbered = item.number == null ? [] : renumber(state, line, item, item.number + 2);
    return {
      changes: [{ from: main.head, insert }, ...numbered],
      selection: { anchor: main.head + insert.length },
      userEvent: "input",
      scrollIntoView: true,
    };
  }
  const quote = QUOTE_RE.exec(line.text);
  if (quote && col >= quote[1].length) {
    if (!quote[2].trim()) return leave(state, line, line.from);
    const insert = `\n${quote[1]}`;
    return { changes: { from: main.head, insert }, selection: { anchor: main.head + insert.length }, userEvent: "input", scrollIntoView: true };
  }
  return null;
}

/** Tab and Shift+Tab on list items: one level in or out. */
export function indentItems(state: EditorState, dir: 1 | -1): TransactionSpec | null {
  const changes: ChangeSpec[] = [];
  let items = 0;
  for (const line of selectedLines(state)) {
    const item = itemOf(line.text);
    if (!item || !isProse(state, line.from)) continue;
    items++;
    const at = line.from + item.quote.length;
    if (dir > 0) changes.push({ from: at, insert: INDENT });
    else if (item.indent) changes.push({ from: at, to: at + (item.indent[0] === "\t" ? 1 : Math.min(INDENT.length, item.indent.length)) });
  }
  if (!items) return null;
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1), userEvent: dir > 0 ? "input.indent" : "delete.dedent" };
}

/** Backspace right after an item's marker takes the whole marker: the line is plain text again. */
export function deleteMarker(state: EditorState): TransactionSpec | null {
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return null;
  const line = state.doc.lineAt(main.head);
  const item = itemOf(line.text);
  if (!item || main.head - line.from !== item.text || !isProse(state, line.from)) return null;
  const from = line.from + item.quote.length + item.indent.length;
  return { changes: { from, to: main.head }, userEvent: "delete.backward" };
}

/** The change that sets a task line's state: one character, so the caret stays where it is. */
export function taskChange(line: Line, next: TaskState | null): ChangeSpec | null {
  const task = tasksOf(line.text)[0];
  if (!task) return null;
  const state = next === null ? (task.state === "done" ? "todo" : "done") : next === task.state ? "todo" : next;
  const text = setTaskState(line.text, 0, state);
  let at = 0;
  while (at < text.length && text[at] === line.text[at]) at++;
  return at === text.length ? null : { from: line.from + at, to: line.from + at + 1, insert: text[at] };
}

/** Mod+Enter: done and back, for every task line in the selection. */
export function toggleTasks(state: EditorState): TransactionSpec | null {
  const changes = selectedLines(state).flatMap((line) => taskChange(line, null) ?? []);
  return changes.length ? { changes, userEvent: "input.task" } : null;
}

/* ── the keys ────────────────────────────────────────────────────────────── */

const SPECS: Partial<Record<EditorCommand, (state: EditorState) => TransactionSpec>> = {
  bold: (s) => toggleInline(s, "**"),
  italic: (s) => toggleInline(s, "*"),
  strike: (s) => toggleInline(s, "~~"),
  code: (s) => toggleInline(s, "`"),
  highlight: (s) => toggleInline(s, "=="),
  link: insertLink,
  h1: (s) => setBlock(s, "h1"),
  h2: (s) => setBlock(s, "h2"),
  h3: (s) => setBlock(s, "h3"),
  bullet: (s) => setBlock(s, "bullet"),
  numbered: (s) => setBlock(s, "numbered"),
  task: (s) => setBlock(s, "task"),
  quote: (s) => setBlock(s, "quote"),
  codeblock: insertCodeBlock,
  table: insertTable,
  divider: insertDivider,
  callout: (s) => insertCallout(s),
  math: insertMath,
  date: (s) => insertDate(s),
};

/** Runs a text command; false when `command` is not one (find and folding live in their own files). */
export function runText(view: EditorView, command: EditorCommand): boolean {
  const spec = SPECS[command];
  if (!spec || view.state.readOnly) return false;
  view.dispatch(spec(view.state));
  return true;
}

const text = (command: EditorCommand) => (view: EditorView) => runText(view, command);
const maybe = (spec: (state: EditorState) => TransactionSpec | null) => (view: EditorView) => {
  const tr = view.state.readOnly ? null : spec(view.state);
  if (tr) view.dispatch(tr);
  return !!tr;
};
const inCode = (state: EditorState) => !isProse(state, state.doc.lineAt(state.selection.main.head).from);

export const formatKeymap: KeyBinding[] = [
  { key: "Mod-b", run: text("bold") },
  { key: "Mod-i", run: text("italic") },
  { key: "Mod-Shift-x", run: text("strike") },
  { key: "Mod-e", run: text("code") },
  { key: "Mod-Shift-h", run: text("highlight") },
  { key: "Mod-k", run: text("link") },
  { key: "Mod-Alt-1", run: text("h1") },
  { key: "Mod-Alt-2", run: text("h2") },
  { key: "Mod-Alt-3", run: text("h3") },
  { key: "Mod-Shift-7", run: text("numbered") },
  { key: "Mod-Shift-8", run: text("bullet") },
  { key: "Mod-Shift-9", run: text("task") },
  { key: "Mod-Enter", run: maybe(toggleTasks) },
  { key: "Enter", run: maybe(continueMarkup) },
  { key: "Backspace", run: maybe(deleteMarker) },
  // outside lists and code Tab does nothing: four spaces at the start of a line would turn it into code
  { key: "Tab", run: (view) => maybe((s) => indentItems(s, 1))(view) || (inCode(view.state) && indentMore(view)) || true },
  { key: "Shift-Tab", run: (view) => maybe((s) => indentItems(s, -1))(view) || (inCode(view.state) && indentLess(view)) || true },
];
