/** Focus mode: the paragraph holding the caret stays at full strength, the rest softens. */
import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { propsOf, stale } from "./host";

/** Blocks that hold other blocks: the caret's paragraph is the one right under them. */
const CONTAINERS = new Set(["Document", "ListItem", "BulletList", "OrderedList", "Blockquote"]);

/** The lines of the block the caret is in: a paragraph, a list item's text, a code block, or just a blank line. */
export function activeBlock(state: EditorState): { from: number; to: number } {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  let node = syntaxTree(state).resolveInner(head, head === line.from ? 1 : -1);
  while (node.parent && !CONTAINERS.has(node.parent.name)) node = node.parent;
  if (CONTAINERS.has(node.name)) return { from: line.from, to: line.to };
  return { from: state.doc.lineAt(node.from).from, to: state.doc.lineAt(node.to).to };
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  if (!propsOf(state).focusMode) return Decoration.none;
  const out: Range<Decoration>[] = [];
  const { from, to } = activeBlock(state);
  for (let pos = from; pos <= to; pos = state.doc.lineAt(pos).to + 1) out.push(Decoration.line({ class: "wn-focus" }).range(pos));
  return Decoration.set(out);
}

export const focusMode = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (stale(u)) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
