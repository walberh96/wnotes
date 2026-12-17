/** The slash menu: `/` at the start of a line or after a space lists what can be inserted,
 *  filtered as you type. */
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { TransactionSpec, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  Calendar, FileText, Flag, Heading1, Heading2, Heading3, Info, Lightbulb, List, ListOrdered, ListTodo, type LucideIcon, Minus, Sigma,
  SquareCode, Table, TextQuote, TriangleExclamationPoint, Workflow,
} from "lucide-react";
import type { EditorCommand, EditorProps } from "../types";
import { insertCallout, insertDiagram, insertTemplate, runText } from "./commands";
import { isProse, propsOf } from "./host";

/** How well `query` finds `text`: 0 when it does not. A prefix beats a word's start, which beats
 *  a part of a word, which beats its letters in order from the start of a word ("rlbk" finds
 *  "Rollback"). */
export function score(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 1;
  const at = t.indexOf(q);
  if (at === 0) return 4;
  const starts = (i: number) => i === 0 || /[\s/_·-]/.test(t[i - 1]);
  if (at > 0) return starts(at) ? 3 : 2;
  for (let from = 0; from < t.length; from++) {
    if (t[from] !== q[0] || !starts(from)) continue;
    let found = 0;
    for (let i = from; i < t.length && found < q.length; i++) if (t[i] === q[found]) found++;
    if (found === q.length) return 1;
  }
  return 0;
}

/** The items `query` finds, best first; equal ones keep their order. `keys` are other words for an item. */
export function rank<T>(items: readonly T[], query: string, name: (item: T) => string, keys?: (item: T) => string): T[] {
  const q = query.trim().toLowerCase();
  return items
    .map((item, order) => {
      const other = keys && q ? Math.max(0, ...keys(item).split(" ").map((key) => (key.startsWith(q) ? 2.5 : 0))) : 0;
      return { item, order, hit: Math.max(score(query, name(item)), other) };
    })
    .filter((entry) => entry.hit > 0)
    .sort((a, b) => b.hit - a.hit || a.order - b.order)
    .map((entry) => entry.item);
}

export interface SlashItem {
  name: string;
  hint: string;
  /** Other words that find it. */
  keys: string;
  section: string;
  icon: LucideIcon;
  run(view: EditorView): void;
}

const command = (name: EditorCommand) => (view: EditorView) => void runText(view, name);
const spec = (make: (state: EditorState) => TransactionSpec) => (view: EditorView) => view.dispatch(make(view.state));

const ITEMS: SlashItem[] = [
  { name: "Heading 1", hint: "A section's title", keys: "h1 title", section: "Text", icon: Heading1, run: command("h1") },
  { name: "Heading 2", hint: "A subsection", keys: "h2 subtitle", section: "Text", icon: Heading2, run: command("h2") },
  { name: "Heading 3", hint: "A smaller heading", keys: "h3", section: "Text", icon: Heading3, run: command("h3") },
  { name: "Bullet list", hint: "A plain list", keys: "ul unordered", section: "Lists", icon: List, run: command("bullet") },
  { name: "Numbered list", hint: "Steps in order", keys: "ol ordered", section: "Lists", icon: ListOrdered, run: command("numbered") },
  { name: "Task", hint: "Something to do, with a checkbox", keys: "todo checkbox check", section: "Lists", icon: ListTodo, run: command("task") },
  { name: "Quote", hint: "Someone else's words", keys: "blockquote cite", section: "Blocks", icon: TextQuote, run: command("quote") },
  { name: "Code block", hint: "Code, colored by its language", keys: "fence snippet pre", section: "Blocks", icon: SquareCode, run: command("codeblock") },
  { name: "Table", hint: "Rows and columns", keys: "grid", section: "Blocks", icon: Table, run: command("table") },
  { name: "Divider", hint: "A line between two parts", keys: "rule hr separator line", section: "Blocks", icon: Minus, run: command("divider") },
  { name: "Note", hint: "A callout worth knowing", keys: "callout info", section: "Callouts", icon: Info, run: spec((s) => insertCallout(s, "note")) },
  { name: "Tip", hint: "A callout with advice", keys: "callout hint idea", section: "Callouts", icon: Lightbulb, run: spec((s) => insertCallout(s, "tip")) },
  { name: "Warning", hint: "A callout to be careful", keys: "callout caution alert danger", section: "Callouts", icon: TriangleExclamationPoint, run: spec((s) => insertCallout(s, "warning")) },
  { name: "Decision", hint: "A callout for what was decided", keys: "callout decided", section: "Callouts", icon: Flag, run: spec((s) => insertCallout(s, "decision")) },
  { name: "Math block", hint: "A formula, drawn with KaTeX", keys: "latex formula equation katex", section: "Blocks", icon: Sigma, run: command("math") },
  { name: "Diagram", hint: "A Mermaid flowchart or sequence", keys: "mermaid flowchart chart graph", section: "Blocks", icon: Workflow, run: spec(insertDiagram) },
  { name: "Today's date", hint: "The date, as 2026-12-31", keys: "date now day", section: "Insert", icon: Calendar, run: command("date") },
];

/** Everything the menu offers: the built-in items, then the templates it was given. */
export function slashItems(templates: EditorProps["templates"]): SlashItem[] {
  return [
    ...ITEMS,
    ...templates.map(
      (t): SlashItem => ({
        name: t.title,
        hint: "Template",
        keys: "template",
        section: "Templates",
        icon: FileText,
        run: spec((s) => insertTemplate(s, t.body)),
      }),
    ),
  ];
}

export const filterSlash = (items: SlashItem[], query: string) =>
  rank(items, query, (item) => item.name, (item) => item.keys);

const SECTIONS = ["Text", "Lists", "Blocks", "Callouts", "Insert", "Templates"];

export function slashSource(cx: CompletionContext): CompletionResult | null {
  // a slash that starts a word; the query may hold spaces ("code block")
  const m = cx.matchBefore(/(?:^|\s)\/(?:[^\s/][^/\n]*)?$/);
  if (!m || cx.state.readOnly) return null;
  const from = m.from + m.text.indexOf("/");
  if (!isProse(cx.state, from)) return null;
  const query = m.text.slice(m.text.indexOf("/") + 1);
  const items = filterSlash(slashItems(propsOf(cx.state).templates), query);
  if (!items.length) return null;
  const options = items.map(
    (item): Completion & { icon: LucideIcon } => ({
      label: item.name,
      detail: item.hint,
      icon: item.icon,
      // sections only while browsing: a search lists its best match first
      section: query ? undefined : { name: item.section, rank: SECTIONS.indexOf(item.section) },
      apply(view, _completion, start, end) {
        view.dispatch({ changes: { from: start, to: end }, userEvent: "input.complete" });
        item.run(view);
      },
    }),
  );
  return { from, to: cx.pos, options, filter: false };
}
