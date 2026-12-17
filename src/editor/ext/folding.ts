/** Folding: a heading shows a chevron on hover that folds its section. */
import { codeFolding, ensureSyntaxTree, foldable, foldCode, foldedRanges, foldEffect, foldState, unfoldAll, unfoldCode, unfoldEffect } from "@codemirror/language";
import type { EditorState, Range, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { ChevronDown } from "lucide-react";
import { el, stale } from "./host";
import { icon } from "./icons";

/** The fold that starts at the end of a heading's line, if there is one. */
function foldAt(state: EditorState, lineEnd: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  foldedRanges(state).between(lineEnd, lineEnd, (from, to) => {
    if (from === lineEnd) found = { from, to };
  });
  return found;
}

class Chevron extends WidgetType {
  constructor(readonly folded: boolean) {
    super();
  }
  eq(other: Chevron) {
    return other.folded === this.folded;
  }
  toDOM(view: EditorView) {
    const chevron = el("span", `wn-fold${this.folded ? " wn-folded" : ""}`, icon(ChevronDown, 15));
    chevron.setAttribute("role", "button");
    chevron.setAttribute("aria-label", this.folded ? "Unfold the section" : "Fold the section");
    chevron.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(chevron));
      const folded = foldAt(view.state, line.to);
      const range = folded ?? foldable(view.state, line.from, line.to);
      if (range) view.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of(range) });
    });
    return chevron;
  }
  ignoreEvent() {
    return true;
  }
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.text[0] !== "#") continue;
      const folded = foldAt(state, line.to) != null;
      if (folded || foldable(state, line.from, line.to))
        out.push(Decoration.widget({ widget: new Chevron(folded), side: -1 }).range(line.from));
    }
  }
  return Decoration.set(out, true);
}

const chevrons = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (stale(u) || u.startState.field(foldState, false) !== u.state.field(foldState, false)) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** Folds every heading's section, the nested ones too: unfolding one shows its own still folded. */
export function foldAll(view: EditorView): boolean {
  const { state } = view;
  ensureSyntaxTree(state, state.doc.length, 500);
  const effects: StateEffect<unknown>[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const range = line.text[0] === "#" && !foldAt(state, line.to) ? foldable(state, line.from, line.to) : null;
    if (range) effects.push(foldEffect.of(range));
  }
  if (effects.length) view.dispatch({ effects });
  return true;
}
export { unfoldAll };

export const folding = [
  codeFolding({
    placeholderDOM(_view, onclick) {
      const more = el("span", "wn-fold-more", "···");
      more.title = "Unfold";
      more.onclick = onclick;
      return more;
    },
  }),
  chevrons,
  keymap.of([
    { key: "Ctrl-Shift-[", mac: "Cmd-Alt-[", run: foldCode },
    { key: "Ctrl-Shift-]", mac: "Cmd-Alt-]", run: unfoldCode },
  ]),
];
