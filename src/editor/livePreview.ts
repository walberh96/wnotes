import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

/** Nodes in the lezer-markdown tree that are pure syntax. */
const SYNTAX_NODES = new Set([
  "HeaderMark",
  "EmphasisMark",
  "StrongEmphasisMark",
  "CodeMark",
  "QuoteMark",
  "LinkMark",
  "StrikethroughMark",
]);

const hide = Decoration.replace({});

/**
 * Hides markdown marks except on the line holding the cursor. This is the
 * behavior that defines the editor: you write markdown, you read formatted
 * text, and there are never two modes.
 */
function build(view: EditorView): DecorationSet {
  const marks: Range<Decoration>[] = [];
  const active = new Set(
    view.state.selection.ranges.flatMap((r) => {
      const from = view.state.doc.lineAt(r.from).number;
      const to = view.state.doc.lineAt(r.to).number;
      const lines: number[] = [];
      for (let n = from; n <= to; n++) lines.push(n);
      return lines;
    }),
  );

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (!SYNTAX_NODES.has(node.name)) return;
        if (node.to <= node.from) return;
        if (active.has(view.state.doc.lineAt(node.from).number)) return;
        marks.push(hide.range(node.from, node.to));
      },
    });
  }
  return Decoration.set(marks, true);
}

export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = build(view);
    }

    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const quoteLine = Decoration.line({ class: "cm-quote-line" });

/** A violet rule down the left edge of every blockquote line. */
function buildQuoteLines(view: EditorView): DecorationSet {
  const marks: Range<Decoration>[] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "Blockquote") return;
        let pos = node.from;
        while (pos <= node.to) {
          const line = view.state.doc.lineAt(pos);
          if (!seen.has(line.from)) {
            seen.add(line.from);
            marks.push(quoteLine.range(line.from));
          }
          if (line.to >= node.to) break;
          pos = line.to + 1;
        }
      },
    });
  }
  return Decoration.set(marks, true);
}

export const quoteLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildQuoteLines(view);
    }

    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) {
        this.decorations = buildQuoteLines(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);
