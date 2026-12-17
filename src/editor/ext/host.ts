/** What every extension shares: the live props, whether the editor has focus, and when to redraw. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, Facet, StateEffect, StateField, type Transaction } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { EditorProps } from "../types";

/** A box with the newest props: a changed callback or list never rebuilds the state. */
export const hostFacet = Facet.define<{ current: EditorProps }, { current: EditorProps }>({
  combine: (v) => v[0],
});
export const propsOf = (state: EditorState): EditorProps => state.facet(hostFacet).current;

/** A prop that changes what is drawn (notes, focusMode) changed. */
export const propsChanged = StateEffect.define<null>();
export const setFocused = StateEffect.define<boolean>();

const focused = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) value = e.value;
    return value;
  },
});

/** CodeMirror drops its focus effect when another transaction comes in the same tick; this
 *  notices the field disagreeing with the view and sets it right. */
const mendFocus = ViewPlugin.define((view) => {
  let queued = false;
  return {
    update() {
      if (queued || view.hasFocus === view.state.field(focused)) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (view.dom.isConnected && view.hasFocus !== view.state.field(focused)) syncFocus(view);
      });
    },
  };
});

export const focusTracking = [focused, EditorView.focusChangeEffect.of((_, focusing) => setFocused.of(focusing)), mendFocus];

export const hasFocus = (state: EditorState) => state.field(focused);

/** A state put into the view by hand starts unfocused: tell it the truth. */
export function syncFocus(view: EditorView) {
  view.dispatch({ effects: setFocused.of(view.hasFocus) });
}

/** Whether marks may show at [from, to]: focused, editable, and a selection range touches it. */
export function revealer(state: EditorState): (from: number, to: number) => boolean {
  if (!state.field(focused) || state.readOnly) return () => false;
  const ranges = state.selection.ranges;
  return (from, to) => ranges.some((r) => r.from <= to && r.to >= from);
}

const drawn = (tr: Transaction) => tr.reconfigured || tr.effects.some((e) => e.is(setFocused) || e.is(propsChanged));

/** Whether a plugin's decorations may be stale after this update. */
export const stale = (u: ViewUpdate) =>
  u.docChanged || u.viewportChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state) || u.transactions.some(drawn);

/** The same question for a state field. */
export const staleTr = (tr: Transaction) =>
  tr.docChanged || !!tr.selection || drawn(tr) || syntaxTree(tr.startState) !== syntaxTree(tr.state);

/** A caret arrived (no typing): marks it uncovers may fade in. */
export const arrived = (u: ViewUpdate) =>
  !u.docChanged && (u.selectionSet || u.transactions.some((tr) => tr.effects.some((e) => e.is(setFocused))));

const NOT_PROSE = new Set([
  "FencedCode", "CodeBlock", "InlineCode", "CodeText", "CodeInfo", "HTMLBlock", "HTMLTag",
  "URL", "InlineMath", "MathBlock", "Comment", "CommentBlock",
]);

/** False inside code, math, HTML and URLs: tags, links and tasks are not read there. */
export function isProse(state: EditorState, pos: number): boolean {
  for (let n: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent as typeof n)
    if (NOT_PROSE.has(n.name)) return false;
  return true;
}

/** The columns a run of indentation takes, a tab counting four (as the core counts it). */
export const columns = (text: string) => text.replace(/\t/g, "    ").length;

/** A small element, for widgets. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const child of children) if (child != null) node.append(child);
  return node;
}
