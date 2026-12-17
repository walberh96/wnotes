/** Live Markdown: you write Markdown and read formatted text. Marks hide unless the caret is on
 *  them and the editor has focus; headings, emphasis, lists, quotes, rules and links draw as what they are. */
import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { TASK_RE } from "../../core/markdown";
import { calloutOf } from "./callouts";
import { arrived, columns, el, propsOf, revealer, stale } from "./host";

const hidden = Decoration.replace({});
const INLINE: Record<string, string> = {
  Emphasis: "wn-em",
  StrongEmphasis: "wn-strong",
  Strikethrough: "wn-strike",
  Highlight: "wn-hl",
  InlineCode: "wn-code",
};
const MARKS = new Set(["EmphasisMark", "StrikethroughMark", "HighlightMark", "CodeMark"]);
const HTML = new Set(["HTMLBlock", "HTMLTag", "Comment", "CommentBlock"]);
/** The longest mark that hangs in the margin: `###### ` */
const HANG_MAX = 7;

interface LineInfo {
  cls: string[];
  /** How many quotes deep. */
  quote: number;
  /** Where the quote marks end. */
  quoteEnd: number;
  quoteFrom: number;
  /** The list prefix (indentation, marker, space): drawn in the mono face so wrapped text hangs under it. */
  pre: [number, number] | null;
  inList: boolean;
  callout: boolean;
}

function build(view: EditorView, fresh: boolean, before: Set<number>): { deco: DecorationSet; shown: Set<number> } {
  const { state } = view;
  const { doc } = state;
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  const shown = new Set<number>();
  const lines = new Map<number, LineInfo>();
  const quotes = new Set<number>();

  const info = (from: number): LineInfo => {
    let value = lines.get(from);
    if (!value) lines.set(from, (value = { cls: [], quote: 0, quoteFrom: -1, quoteEnd: from, pre: null, inList: false, callout: false }));
    return value;
  };
  /** A mark the caret uncovered: muted, and fading in when the caret has just arrived. */
  const mark = (from: number, to: number, cls = "wn-mark") => {
    shown.add(from);
    out.push(Decoration.mark({ class: fresh && !before.has(from) ? `${cls} wn-in` : cls }).range(from, to));
  };
  const toggle = (show: boolean, from: number, to: number) => (show ? mark(from, to) : out.push(hidden.range(from, to)));

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const { name } = node;

        const heading = /^ATXHeading(\d)$/.exec(name);
        if (heading) {
          const line = doc.lineAt(node.from);
          const active = reveal(line.from, line.to);
          info(line.from).cls.push(`wn-h wn-h${heading[1]}${active ? " wn-h-active" : ""}`);
          const marks = /^#{1,6}[ \t]*/.exec(doc.sliceString(node.from, Math.min(node.to, node.from + 16)))?.[0].length ?? 0;
          if (!marks) return;
          if (!active) out.push(hidden.range(node.from, node.from + marks));
          // the marks hang in the margin, so the heading's text never moves
          else mark(node.from, node.from + marks, marks <= HANG_MAX ? `wn-hang wn-hang-${marks}` : "wn-mark");
          return;
        }
        if (name === "SetextHeading1" || name === "SetextHeading2") {
          const last = doc.lineAt(node.to);
          for (let pos = node.from; pos < last.from; pos = doc.lineAt(pos).to + 1)
            info(doc.lineAt(pos).from).cls.push(`wn-h wn-h${name.slice(-1)}`);
          info(last.from).cls.push("wn-setext");
          return;
        }

        if (INLINE[name]) {
          out.push(Decoration.mark({ class: INLINE[name] }).range(node.from, node.to));
          return;
        }
        if (MARKS.has(name)) {
          const parent = node.node.parent!;
          // a fence's marks belong to the code block
          if (parent.name !== "FencedCode") toggle(reveal(parent.from, parent.to), node.from, node.to);
          return;
        }
        if (name === "Escape") {
          if (!reveal(node.from, node.to)) out.push(hidden.range(node.from, node.from + 1));
          return;
        }

        if (name === "Link") {
          const url = node.node.getChild("URL");
          const marks = node.node.getChildren("LinkMark");
          // a reference link or the inside of a `[[wiki link]]`: left as written
          if (!url || marks.length < 4) return;
          const href = doc.sliceString(url.from, url.to);
          if (marks[1].from > marks[0].to)
            // the address shows on hover: a link's words may name one place and lead to another
            out.push(Decoration.mark({ class: "wn-url", attributes: { "data-href": href, title: href } }).range(marks[0].to, marks[1].from));
          if (reveal(node.from, node.to)) {
            mark(marks[0].from, marks[0].to);
            mark(marks[1].from, node.to, "wn-mark wn-href");
          } else if (!href.startsWith("wn-blob:")) {
            // an attachment draws as a file chip (media.ts)
            out.push(hidden.range(marks[0].from, marks[0].to), hidden.range(marks[1].from, node.to));
          }
          return;
        }
        if (name === "URL") {
          const parent = node.node.parent!.name;
          if (parent === "Link" || parent === "Image" || parent === "LinkReference") return;
          const href = doc.sliceString(node.from, node.to);
          out.push(Decoration.mark({ class: "wn-url", attributes: { "data-href": href } }).range(node.from, node.to));
          return;
        }
        if (name === "LinkMark") {
          const parent = node.node.parent!;
          if (parent.name === "Autolink") toggle(reveal(parent.from, parent.to), node.from, node.to);
          return;
        }
        if (HTML.has(name)) {
          out.push(Decoration.mark({ class: "wn-html" }).range(node.from, node.to));
          return false;
        }

        if (name === "Blockquote") {
          if (quotes.has(node.from)) return;
          quotes.add(node.from);
          const callout = calloutOf(doc.lineAt(node.from).text) != null;
          for (let pos = node.from; pos <= node.to; ) {
            const line = doc.lineAt(pos);
            const value = info(line.from);
            value.quote++;
            value.callout ||= callout;
            pos = line.to + 1;
          }
          return;
        }
        if (name === "QuoteMark") {
          const line = doc.lineAt(node.from);
          const value = info(line.from);
          if (value.quoteFrom < 0) value.quoteFrom = node.from;
          value.quoteEnd = node.to + (doc.sliceString(node.to, node.to + 1) === " " ? 1 : 0);
          return;
        }

        if (name === "ListItem") {
          for (let pos = node.from; pos <= node.to; ) {
            const line = doc.lineAt(pos);
            info(line.from).inList = true;
            pos = line.to + 1;
          }
          return;
        }
        if (name === "ListMark") {
          const line = doc.lineAt(node.from);
          // a task's prefix is its checkbox (tasks.ts)
          if (TASK_RE.test(line.text)) return;
          const value = info(line.from);
          let end = node.to;
          while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
          value.pre = [Math.max(value.quoteEnd, line.from), end];
          if (node.node.parent?.parent?.name === "OrderedList") out.push(Decoration.mark({ class: "wn-num" }).range(node.from, node.to));
          else if (reveal(node.from, node.to)) mark(node.from, node.to);
          // the dash stays in the text, drawn as a bullet: nothing moves when it shows
          else out.push(Decoration.mark({ class: "wn-bullet" }).range(node.from, node.to));
          return;
        }

        if (name === "HorizontalRule") {
          const line = doc.lineAt(node.from);
          info(line.from).cls.push(reveal(line.from, line.to) ? "wn-hr wn-hr-active" : "wn-hr");
          return;
        }
        if (name === "CodeBlock") {
          for (let pos = node.from; pos <= node.to; pos = doc.lineAt(pos).to + 1) info(doc.lineAt(pos).from).cls.push("wn-indented");
        }
      },
    });
  }

  for (const [from, value] of lines) {
    const line = doc.lineAt(from);
    if (value.quoteFrom >= 0) {
      const length = value.quoteEnd - value.quoteFrom;
      if (!reveal(line.from, line.to)) out.push(hidden.range(value.quoteFrom, value.quoteEnd));
      else mark(value.quoteFrom, value.quoteEnd, length <= HANG_MAX ? `wn-hang wn-hang-${length}` : "wn-mark");
    }
    // a line that continues a list item: its indentation takes the same width as the item's prefix
    if (!value.pre && value.inList && !TASK_RE.test(line.text)) {
      const start = Math.max(value.quoteEnd, line.from);
      const indent = /^[ \t]*/.exec(doc.sliceString(start, line.to))![0].length;
      if (indent) value.pre = [start, start + indent];
    }
    const style: string[] = [];
    if (value.quote && !value.callout) {
      value.cls.push("wn-quote");
      style.push(`--wn-q:${value.quote}`);
    }
    if (value.pre) {
      value.cls.push("wn-li");
      style.push(`--wn-pad:${columns(doc.sliceString(value.pre[0], value.pre[1]))}`);
      out.push(Decoration.mark({ class: "wn-pre" }).range(value.pre[0], value.pre[1]));
    }
    if (value.cls.length || style.length)
      out.push(Decoration.line({ attributes: { class: value.cls.join(" "), ...(style.length ? { style: style.join(";") } : {}) } }).range(from));
  }
  return { deco: Decoration.set(out, true), shown };
}

const decorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    shown: Set<number>;
    constructor(view: EditorView) {
      ({ deco: this.decorations, shown: this.shown } = build(view, false, new Set()));
    }
    update(u: ViewUpdate) {
      if (stale(u)) ({ deco: this.decorations, shown: this.shown } = build(u.view, arrived(u), this.shown));
    }
  },
  { decorations: (v) => v.decorations },
);

/** Ctrl/Cmd+click opens a link; a plain click does when the note cannot be edited. */
const openLinks = EditorView.domEventHandlers({
  mousedown(event, view) {
    const link = (event.target as HTMLElement).closest?.<HTMLElement>(".wn-url");
    if (!link || event.button !== 0 || !(event.metaKey || event.ctrlKey || view.state.readOnly)) return false;
    event.preventDefault();
    propsOf(view.state).onOpenUrl(link.dataset.href!);
    return true;
  },
});

/** The list prefix is set in the mono face: its width, measured, is what wrapped lines hang by. */
const monoWidth = ViewPlugin.define((view) => {
  const probe = el("span", "wn-pre wn-probe", "0000000000");
  const measure = () => {
    if (!view.dom.isConnected) return;
    view.scrollDOM.append(probe);
    const size = parseFloat(getComputedStyle(view.scrollDOM).fontSize);
    const width = probe.getBoundingClientRect().width / 10;
    probe.remove();
    if (size && width) view.dom.style.setProperty("--wn-mono", `${(width / size).toFixed(4)}em`);
  };
  const frame = requestAnimationFrame(measure);
  document.fonts?.addEventListener("loadingdone", measure);
  return {
    destroy() {
      cancelAnimationFrame(frame);
      document.fonts?.removeEventListener("loadingdone", measure);
    },
  };
});

export const live = [decorations, openLinks, monoWidth];
