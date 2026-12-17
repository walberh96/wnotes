/** Links between notes: `[[Title]]` draws as a chip in the notebook's hue, opens on click, shows a
 *  preview on hover, and completes from the notes when `[[` is typed. */
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { type EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration, type DecorationSet, type EditorView, showTooltip, type Tooltip, type TooltipView, ViewPlugin, type ViewUpdate, WidgetType,
} from "@codemirror/view";
import { FilePlus, FileText, type LucideIcon } from "lucide-react";
import { LINK_RE } from "../../core/markdown";
import { el, isProse, propsOf, revealer, stale } from "./host";
import { leave } from "./layer";
import { rank } from "./slash";

/** How long the mouse rests on a link before its preview shows. */
const HOVER_MS = 350;
const key = (title: string) => title.trim().toLowerCase();
const noteOf = (state: EditorState, title: string) => propsOf(state).notes.find((n) => key(n.title) === key(title));

/** The link whose preview shows: where it is and which note it names. */
const preview = StateEffect.define<{ pos: number; title: string } | null>();
const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

class LinkChip extends WidgetType {
  constructor(
    readonly title: string,
    readonly text: string,
    readonly exists: boolean,
  ) {
    super();
  }
  eq(other: LinkChip) {
    return other.title === this.title && other.text === this.text && other.exists === this.exists;
  }
  toDOM(view: EditorView) {
    const chip = el("span", `wn-link${this.exists ? "" : " wn-link-missing"}`, el("i", "wn-dot"), this.text);
    chip.setAttribute("role", "link");
    const hide = () => {
      clearTimeout(timers.get(chip));
      if (view.dom.isConnected && view.state.field(card)) view.dispatch({ effects: preview.of(null) });
    };
    chip.addEventListener("mousedown", (event) => {
      if (event.button > 1) return;
      event.preventDefault();
      hide();
      // a click opens it here; Ctrl/Cmd+click or the middle button, in a tab
      propsOf(view.state).onOpenNote(this.title.trim(), event.button === 1 || event.metaKey || event.ctrlKey ? "tab" : "here");
    });
    chip.addEventListener("mouseenter", () => {
      const show = () => view.dom.isConnected && view.dispatch({ effects: preview.of({ pos: view.posAtDOM(chip), title: this.title }) });
      timers.set(chip, setTimeout(show, HOVER_MS));
    });
    chip.addEventListener("mouseleave", hide);
    return chip;
  }
  destroy(dom: HTMLElement) {
    clearTimeout(timers.get(dom));
  }
  ignoreEvent() {
    return true;
  }
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const reveal = revealer(state);
  const titles = new Set(propsOf(state).notes.map((n) => key(n.title)));
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (!line.text.includes("[[")) continue;
      for (const m of line.text.matchAll(LINK_RE)) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        if (!isProse(state, start)) continue;
        if (reveal(start, end)) out.push(Decoration.mark({ class: "wn-link-raw" }).range(start, end));
        else {
          const chip = new LinkChip(m[1], (m[2] ?? m[1]).trim(), titles.has(key(m[1])));
          out.push(Decoration.replace({ widget: chip }).range(start, end));
        }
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

function createCard(view: EditorView): TooltipView {
  const dom = el("div", "wn-pop wn-card");
  const draw = (state: EditorState) => {
    const shown = state.field(card);
    if (!shown) return;
    const note = noteOf(state, shown.title);
    dom.classList.toggle("wn-card-missing", !note);
    dom.replaceChildren(
      el("div", "wn-card-title", el("i", "wn-dot"), note?.title ?? shown.title.trim()),
      el("div", "wn-card-text", note ? note.excerpt || "An empty note." : "This note does not exist yet. Click the link to create it."),
    );
  };
  draw(view.state);
  return { dom, offset: { x: 0, y: 6 }, update: (u) => draw(u.state), destroy: () => leave(dom) };
}

const card = StateField.define<{ pos: number; title: string } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(preview)) return e.value;
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) =>
    showTooltip.from(field, (shown): Tooltip | null => shown && { pos: shown.pos, above: false, arrow: false, create: createCard }),
});

/** `[[` completes from the other notes; what was typed can also be linked as a note still to be made. */
export function linkSource(cx: CompletionContext): CompletionResult | null {
  const m = cx.matchBefore(/\[\[[^[\]|\n]*$/);
  if (!m || cx.state.readOnly || !isProse(cx.state, m.from)) return null;
  const query = m.text.slice(2).trim();
  const { notes, noteId } = propsOf(cx.state);
  const apply = (title: string): Completion["apply"] => (view, _completion, from, to) => {
    // a link that was already closed keeps its brackets
    const closed = view.state.sliceDoc(to, to + 2) === "]]";
    const insert = `[[${title}]]`;
    view.dispatch({ changes: { from, to: closed ? to + 2 : to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.complete" });
  };
  const found = rank(notes.filter((n) => n.id !== noteId), query, (n) => n.title).slice(0, 40);
  const options = found.map(
    (n): Completion & { icon: LucideIcon } => ({ label: n.title, detail: n.excerpt.slice(0, 48), icon: FileText, apply: apply(n.title) }),
  );
  if (query && !notes.some((n) => key(n.title) === key(query)))
    options.push({ label: query, detail: "A new note", icon: FilePlus, apply: apply(query) });
  return options.length ? { from: m.from, to: cx.pos, options, filter: false } : null;
}

export const links = [chips, card];
