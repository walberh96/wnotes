/** Math and diagrams: `$inline$` and `$$block$$` drawn with KaTeX, a `mermaid` code block drawn as
 *  its diagram, both only while the caret is outside. Both libraries load when first needed. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { el, revealer, stale, staleTr } from "./host";

type Katex = typeof import("katex").default;
type Mermaid = typeof import("mermaid").default;
let katex: Katex | null = null;
let katexLoading: Promise<Katex> | null = null;
let mermaidLoading: Promise<Mermaid> | null = null;

const loadKatex = () =>
  (katexLoading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([module]) => (katex = module.default)));

/** Mermaid computes its own shades, so it needs the tokens' values, not their names. */
function loadMermaid(view: EditorView): Promise<Mermaid> {
  return (mermaidLoading ??= import("mermaid").then(({ default: mermaid }) => {
    const style = getComputedStyle(view.dom);
    const token = (name: string) => style.getPropertyValue(name).trim();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: "base",
      look: "classic",
      fontFamily: token("--f-ui"),
      themeVariables: {
        darkMode: true,
        background: token("--card"),
        primaryColor: token("--raised"),
        primaryTextColor: token("--tx"),
        primaryBorderColor: token("--line-strong"),
        secondaryColor: token("--win"),
        tertiaryColor: token("--board"),
        lineColor: token("--tx-3"),
        textColor: token("--tx-2"),
        fontSize: "14px",
      },
    });
    return mermaid;
  }));
}

/** A formula's or a diagram's error, short enough to sit in its place. */
const reason = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^KaTeX parse error: /, "").split("\n").slice(0, 3).join(" ").slice(0, 200);

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly block: boolean,
  ) {
    super();
  }
  eq(other: MathWidget) {
    return other.tex === this.tex && other.block === this.block;
  }
  toDOM(view: EditorView) {
    const dom = el(this.block ? "div" : "span", `wn-math${this.block ? " wn-math-block" : ""}`);
    const draw = (lib: Katex) => {
      try {
        lib.render(this.tex, dom, { displayMode: this.block, throwOnError: true });
      } catch (error) {
        dom.classList.add("wn-error");
        dom.textContent = reason(error);
      }
      view.requestMeasure();
    };
    if (katex) draw(katex);
    else {
      dom.textContent = this.tex;
      loadKatex().then(draw, (error) => {
        dom.classList.add("wn-error");
        dom.textContent = reason(error);
      });
    }
    return dom;
  }
  ignoreEvent() {
    return false;
  }
}

/** Diagrams already drawn, by their source: a diagram redrawn takes its place at once. */
const diagrams = new Map<string, { svg?: string; error?: string }>();
const KEPT = 40;
let serial = 0;

async function diagram(view: EditorView, source: string): Promise<{ svg?: string; error?: string }> {
  const kept = diagrams.get(source);
  if (kept) return kept;
  const id = `wn-diagram-${++serial}`;
  let result: { svg?: string; error?: string };
  try {
    const mermaid = await loadMermaid(view);
    result = { svg: (await mermaid.render(id, source)).svg };
  } catch (error) {
    // mermaid may leave its scratch element behind when it fails
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
    result = { error: reason(error) };
  }
  diagrams.set(source, result);
  if (diagrams.size > KEPT) diagrams.delete(diagrams.keys().next().value!);
  return result;
}

/** Takes away what could act in a drawn diagram: where links lead, and form controls. */
export function disarm(root: Element): void {
  for (const link of root.querySelectorAll("a")) {
    for (const name of ["href", "xlink:href", "target", "ping"]) link.removeAttribute(name);
  }
  root.querySelectorAll("form, input, button, select, textarea, iframe, object, embed, meta, base").forEach((el) => el.remove());
}

class DiagramWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }
  eq(other: DiagramWidget) {
    return other.source === this.source;
  }
  toDOM(view: EditorView) {
    const dom = el("div", "wn-diagram");
    const show = ({ svg, error }: { svg?: string; error?: string }) => {
      dom.classList.toggle("wn-error", !svg);
      // the SVG is mermaid's own, made under its strict security level, which still lets a
      // label carry a link or a form: a diagram is a picture here, nothing in it acts
      if (svg) {
        dom.innerHTML = svg;
        disarm(dom);
      } else dom.textContent = error ?? "";
      view.requestMeasure();
    };
    const kept = diagrams.get(this.source);
    if (kept) show(kept);
    else {
      dom.textContent = "Drawing the diagram…";
      diagram(view, this.source).then(show);
    }
    return dom;
  }
  ignoreEvent() {
    return false;
  }
}

/* ── in the text ─────────────────────────────────────────────────────────── */

function buildInline(view: EditorView): DecorationSet {
  const { state } = view;
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "InlineMath") return;
        if (reveal(node.from, node.to)) out.push(Decoration.mark({ class: "wn-tex" }).range(node.from, node.to));
        else out.push(Decoration.replace({ widget: new MathWidget(state.sliceDoc(node.from + 1, node.to - 1), false) }).range(node.from, node.to));
        return false;
      },
    });
  }
  return Decoration.set(out, true);
}

const inline = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInline(view);
    }
    update(u: ViewUpdate) {
      if (stale(u)) this.decorations = buildInline(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/* ── blocks ──────────────────────────────────────────────────────────────── */

function buildBlocks(state: EditorState): DecorationSet {
  const reveal = revealer(state);
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Document") return;
      // inside a quote or a list a block keeps its Markdown: its lines carry their marks
      if (node.name !== "MathBlock" && node.name !== "FencedCode") return false;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(node.to).to;
      const shown = reveal(from, to);
      if (node.name === "MathBlock") {
        const tex = state.sliceDoc(node.from, node.to).replace(/^\$\$/, "").replace(/\$\$\s*$/, "").trim();
        if (!shown && tex) out.push(Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(from, to));
        else for (let pos = from; pos <= to; pos = state.doc.lineAt(pos).to + 1) out.push(Decoration.line({ class: "wn-math-src" }).range(pos));
        return false;
      }
      const info = node.node.getChild("CodeInfo");
      const text = node.node.getChild("CodeText");
      if (!shown && info && text && state.sliceDoc(info.from, info.to).trim() === "mermaid" && state.sliceDoc(text.from, text.to).trim())
        out.push(Decoration.replace({ widget: new DiagramWidget(state.sliceDoc(text.from, text.to)), block: true }).range(from, to));
      return false;
    },
  });
  return Decoration.set(out, true);
}

const blocks = StateField.define<DecorationSet>({
  create: buildBlocks,
  update: (value, tr) => (staleTr(tr) ? buildBlocks(tr.state) : value),
  provide: (field) => EditorView.decorations.from(field),
});

export const math = [inline, blocks];
