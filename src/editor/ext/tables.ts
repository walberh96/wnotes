/** Tables: drawn as a table while the caret is outside, as their Markdown while it is inside. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { el, propsOf, revealer, staleTr } from "./host";
import { renderInline } from "./inline";

export type Align = "left" | "center" | "right" | null;
export interface Cell {
  text: string;
  /** Where the cell's text starts in the table's source: a click puts the caret there. */
  from: number;
}
export interface TableData {
  align: Align[];
  head: Cell[];
  rows: Cell[][];
}

/** A row's cells: split at the pipes that are not escaped nor inside inline code. */
function cellsOf(line: string, offset: number): Cell[] {
  const out: Cell[] = [];
  let start = /^\s*\|?/.exec(line)![0].length;
  let code = false;
  for (let i = start; i <= line.length; i++) {
    const ch = line[i];
    if (ch === "\\") i++;
    else if (ch === "`") code = !code;
    else if ((ch === "|" && !code) || i === line.length) {
      const raw = line.slice(start, i);
      // nothing after the closing pipe is a cell
      if (i === line.length && !raw.trim() && out.length) break;
      out.push({ text: raw.trim().replace(/\\\|/g, "|"), from: offset + start + raw.length - raw.trimStart().length });
      start = i + 1;
    }
  }
  return out;
}

/** Reads a GitHub table: a header row, a row of dashes (with colons for the alignment), and the rows. */
export function parseTable(source: string): TableData | null {
  const lines = source.split("\n");
  if (lines.length < 2) return null;
  const head = cellsOf(lines[0], 0);
  const rule = cellsOf(lines[1], 0).map((c) => c.text);
  if (!head.length || rule.length !== head.length || !rule.every((c) => /^:?-+:?$/.test(c))) return null;
  const align = rule.map((c): Align => (c.endsWith(":") ? (c.startsWith(":") ? "center" : "right") : c.startsWith(":") ? "left" : null));
  const rows: Cell[][] = [];
  let offset = lines[0].length + lines[1].length + 2;
  for (const line of lines.slice(2)) {
    if (line.trim()) {
      const cells = cellsOf(line, offset).slice(0, head.length);
      // a short row is filled out; a click on a missing cell goes to the row's end
      while (cells.length < head.length) cells.push({ text: "", from: offset + line.length });
      rows.push(cells);
    }
    offset += line.length + 1;
  }
  return { align, head, rows };
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly data: TableData,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source;
  }
  toDOM(view: EditorView) {
    const row = (cells: Cell[], tag: "th" | "td") =>
      el(
        "tr",
        "",
        ...cells.map((cell, i) => {
          const node = el(tag, "", renderInline(cell.text));
          if (this.data.align[i]) node.style.textAlign = this.data.align[i]!;
          node.dataset.from = String(cell.from);
          return node;
        }),
      );
    const table = el("table", "", el("thead", "", row(this.data.head, "th")), el("tbody", "", ...this.data.rows.map((r) => row(r, "td"))));
    const wrap = el("div", "wn-table", table);
    // a click on a cell opens the Markdown with the caret in that cell
    wrap.addEventListener("mousedown", (event) => {
      const cell = (event.target as HTMLElement).closest?.<HTMLElement>("th, td");
      if (!cell || event.button !== 0) return;
      event.preventDefault();
      const link = (event.target as HTMLElement).closest<HTMLElement>(".wn-url");
      if (link && (event.metaKey || event.ctrlKey || view.state.readOnly)) return propsOf(view.state).onOpenUrl(link.dataset.href!);
      if (view.state.readOnly) return;
      view.dispatch({ selection: { anchor: view.posAtDOM(wrap) + Number(cell.dataset.from) } });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

function build(state: EditorState): DecorationSet {
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Document") return;
      // a table inside a quote or a list keeps its Markdown: its lines carry their marks
      if (node.name !== "Table") return false;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      const source = state.sliceDoc(from, to);
      const data = reveal(from, to) ? null : parseTable(source);
      if (data) out.push(Decoration.replace({ widget: new TableWidget(source, data), block: true }).range(from, to));
      else for (let pos = from; pos <= to; pos = state.doc.lineAt(pos).to + 1) out.push(Decoration.line({ class: "wn-table-src" }).range(pos));
      return false;
    },
  });
  return Decoration.set(out, true);
}

export const tables = StateField.define<DecorationSet>({
  create: build,
  update: (value, tr) => (staleTr(tr) ? build(tr.state) : value),
  provide: (field) => EditorView.decorations.from(field),
});
