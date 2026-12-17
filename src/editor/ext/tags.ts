/** Tags: `#tag` draws as a small chip, opens on click, and completes from the vault's tags. */
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { Hash, type LucideIcon } from "lucide-react";
import { TAG_RE } from "../../core/markdown";
import { isProse, propsOf, stale } from "./host";
import { rank } from "./slash";

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (!line.text.includes("#")) continue;
      for (const m of line.text.matchAll(TAG_RE)) {
        const start = line.from + m.index + m[1].length;
        // the chip is a class on the text itself: it takes no room, so typing a tag moves nothing
        if (isProse(state, start))
          out.push(Decoration.mark({ class: "wn-tag", attributes: { "data-tag": m[2] } }).range(start, start + 1 + m[2].length));
      }
    }
  }
  return Decoration.set(out, true);
}

const chips = ViewPlugin.fromClass(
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

const open = EditorView.domEventHandlers({
  mousedown(event, view) {
    const tag = (event.target as HTMLElement).closest?.<HTMLElement>(".wn-tag");
    if (!tag || event.button !== 0 || event.shiftKey) return false;
    event.preventDefault();
    propsOf(view.state).onOpenTag(tag.dataset.tag!);
    return true;
  },
});

export function tagSource(cx: CompletionContext): CompletionResult | null {
  const m = cx.matchBefore(/(?:^|[\s(>])#[\p{L}\p{N}_/-]*$/u);
  if (!m || cx.state.readOnly) return null;
  const from = m.from + m.text.indexOf("#");
  if (!isProse(cx.state, from)) return null;
  const query = m.text.slice(m.text.indexOf("#") + 1);
  const options = rank(propsOf(cx.state).tags, query, (tag) => tag)
    .filter((tag) => tag !== query)
    .slice(0, 40)
    .map((tag): Completion & { icon: LucideIcon } => ({ label: `#${tag}`, icon: Hash, apply: `#${tag}` }));
  return options.length ? { from, to: cx.pos, options, filter: false } : null;
}

export const tags = [chips, open];
