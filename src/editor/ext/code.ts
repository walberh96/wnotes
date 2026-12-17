/** Code blocks: a framed block in the mono face, its fences hidden off the caret, with the
 *  language's name and a copy button. The colors come from the language, loaded when first seen (syntax.ts). */
import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { Check, Copy } from "lucide-react";
import { el, revealer, stale } from "./host";
import { icon } from "./icons";

/** How long the button says "Copied". */
const COPIED_MS = 1400;

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // a WebView without the clipboard API, or without permission for it
    const area = el("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

/** The text between the fences of the block at `pos`. */
function codeAt(view: EditorView, pos: number): string {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(view.state).resolveInner(pos, 1); node; node = node.parent)
    if (node.name === "FencedCode") {
      const text = node.getChild("CodeText");
      return text ? view.state.sliceDoc(text.from, text.to) : "";
    }
  return "";
}

class CopyButton extends WidgetType {
  eq() {
    return true;
  }
  toDOM(view: EditorView) {
    const button = el("button", "wn-copy", icon(Copy, 13), el("span", "", "Copy"));
    button.type = "button";
    button.setAttribute("aria-label", "Copy the code");
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", async () => {
      await copy(codeAt(view, view.posAtDOM(button)));
      button.classList.add("wn-copied");
      button.replaceChildren(icon(Check, 13), el("span", "", "Copied"));
      setTimeout(() => {
        button.classList.remove("wn-copied");
        button.replaceChildren(icon(Copy, 13), el("span", "", "Copy"));
      }, COPIED_MS);
    });
    return button;
  }
  ignoreEvent() {
    return true;
  }
}

class Label extends WidgetType {
  constructor(readonly name: string) {
    super();
  }
  eq(other: Label) {
    return other.name === this.name;
  }
  toDOM() {
    return el("span", "wn-lang", this.name);
  }
  ignoreEvent() {
    return false;
  }
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "FencedCode") return;
        if (seen.has(node.from)) return false;
        seen.add(node.from);
        const first = doc.lineAt(node.from);
        const last = doc.lineAt(node.to);
        const info = node.node.getChild("CodeInfo");
        const marks = node.node.getChildren("CodeMark");
        // a fence still open has no closing line of its own
        const closed = marks.length > 1 && last.number > first.number;
        for (let n = first.number; n <= last.number; n++) {
          const edge = (n === first.number ? " wn-cb-first" : "") + (n === last.number ? " wn-cb-last" : "");
          const fence = n === first.number || (closed && n === last.number) ? " wn-cb-fence" : "";
          out.push(Decoration.line({ class: `wn-cb${edge}${fence}` }).range(doc.line(n).from));
        }
        const shown = reveal(first.from, last.to);
        const name = info ? doc.sliceString(info.from, info.to).trim().split(/\s+/)[0] : "";
        if (shown) {
          out.push(Decoration.mark({ class: "wn-mark" }).range(node.from, first.to));
          if (closed) out.push(Decoration.mark({ class: "wn-mark" }).range(marks[marks.length - 1].from, last.to));
        } else {
          // the fences keep their lines, so nothing moves when the caret comes in
          out.push(Decoration.replace({ widget: new Label(name) }).range(node.from, first.to));
          if (closed) out.push(Decoration.replace({}).range(marks[marks.length - 1].from, last.to));
        }
        out.push(Decoration.widget({ widget: new CopyButton(), side: 1 }).range(first.to));
        return false;
      },
    });
  }
  return Decoration.set(out, true);
}

export const code = ViewPlugin.fromClass(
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
