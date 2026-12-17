/** Callouts: a blockquote opened by `[!note]`, `[!tip]`, `[!warning]` or `[!decision]` draws as a tinted block. */
import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { Flag, Info, Lightbulb, type LucideIcon, TriangleExclamationPoint } from "lucide-react";
import { el, revealer, stale } from "./host";
import { icon } from "./icons";

export type CalloutKind = "note" | "tip" | "warning" | "decision";
const CALLOUT_RE = /^(\s*>\s*)\[!(note|tip|warning|decision)\]/i;
const ICONS: Record<CalloutKind, LucideIcon> = { note: Info, tip: Lightbulb, warning: TriangleExclamationPoint, decision: Flag };
const NAMES: Record<CalloutKind, string> = { note: "Note", tip: "Tip", warning: "Warning", decision: "Decision" };

/** A quote's first line: the callout it opens, with the columns of its `[!kind]` mark. */
export function calloutOf(line: string): { kind: CalloutKind; from: number; to: number } | null {
  const m = CALLOUT_RE.exec(line);
  return m ? { kind: m[2].toLowerCase() as CalloutKind, from: m[1].length, to: m[0].length } : null;
}

class CalloutIcon extends WidgetType {
  constructor(
    readonly kind: CalloutKind,
    readonly named: boolean,
  ) {
    super();
  }
  eq(other: CalloutIcon) {
    return other.kind === this.kind && other.named === this.named;
  }
  toDOM() {
    // a callout without a title of its own is named after its kind
    return el("span", "wn-co-icon", icon(ICONS[this.kind], 15), this.named ? null : NAMES[this.kind]);
  }
  ignoreEvent() {
    return false;
  }
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "Blockquote") return;
        if (seen.has(node.from)) return false;
        seen.add(node.from);
        const first = state.doc.lineAt(node.from);
        const callout = calloutOf(first.text);
        if (!callout) return;
        const last = state.doc.lineAt(node.to);
        for (let n = first.number; n <= last.number; n++) {
          const edge = (n === first.number ? " wn-co-first" : "") + (n === last.number ? " wn-co-last" : "");
          out.push(Decoration.line({ class: `wn-callout wn-co-${callout.kind}${edge}` }).range(state.doc.line(n).from));
        }
        const markFrom = first.from + callout.from;
        const markTo = first.from + callout.to;
        const title = first.text.slice(callout.to);
        if (reveal(markFrom, markTo)) out.push(Decoration.mark({ class: "wn-mark" }).range(markFrom, markTo));
        else {
          const gap = title.length - title.trimStart().length;
          out.push(
            Decoration.replace({ widget: new CalloutIcon(callout.kind, title.trim() !== "") }).range(markFrom, markTo + gap),
          );
        }
        return false;
      },
    });
  }
  return Decoration.set(out, true);
}

export const callouts = ViewPlugin.fromClass(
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
