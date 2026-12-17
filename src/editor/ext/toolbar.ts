/** The floating toolbar: over a selection, once the mouse is up. It never covers the selection
 *  (above it, or below when there is no room) and leaves when the selection ends. */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, showTooltip, type Tooltip, type TooltipView, ViewPlugin } from "@codemirror/view";
import {
  Bold, Code, Heading1, Heading2, Heading3, Highlighter, Italic, Link, List, ListOrdered, ListTodo, type LucideIcon, Strikethrough, TextQuote,
} from "lucide-react";
import type { EditorCommand } from "../types";
import { blockOf, runText } from "./commands";
import { el, hasFocus } from "./host";
import { icon } from "./icons";
import { leave } from "./layer";

const MAC = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform);
/** A shortcut as the person's keyboard names it. */
export const keys = (shortcut: string) =>
  MAC ? shortcut.replace("Mod+", "⌘").replace("Shift+", "⇧").replace("Alt+", "⌥") : shortcut.replace("Mod", "Ctrl");

const BUTTONS: ([EditorCommand, LucideIcon, string] | null)[] = [
  ["bold", Bold, `Bold  ${keys("Mod+B")}`],
  ["italic", Italic, `Italic  ${keys("Mod+I")}`],
  ["strike", Strikethrough, `Strikethrough  ${keys("Mod+Shift+X")}`],
  ["code", Code, `Code  ${keys("Mod+E")}`],
  ["highlight", Highlighter, `Highlight  ${keys("Mod+Shift+H")}`],
  ["link", Link, `Link  ${keys("Mod+K")}`],
  null,
  ["h1", Heading1, `Heading 1  ${keys("Mod+Alt+1")}`],
  ["h2", Heading2, `Heading 2  ${keys("Mod+Alt+2")}`],
  ["h3", Heading3, `Heading 3  ${keys("Mod+Alt+3")}`],
  null,
  ["bullet", List, `Bullet list  ${keys("Mod+Shift+8")}`],
  ["numbered", ListOrdered, `Numbered list  ${keys("Mod+Shift+7")}`],
  ["task", ListTodo, `Task  ${keys("Mod+Shift+9")}`],
  ["quote", TextQuote, "Quote"],
];
const INLINE: Record<string, EditorCommand> = {
  StrongEmphasis: "bold", Emphasis: "italic", Strikethrough: "strike", InlineCode: "code", Highlight: "highlight", Link: "link",
};

/** What the selection's start already is: those buttons show pressed. */
function active(state: EditorState): Set<string> {
  const { from } = state.selection.main;
  const out = new Set<string>([blockOf(state.doc.lineAt(from).text).kind]);
  for (let node: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(from, 1); node; node = node.parent as typeof node)
    if (INLINE[node.name]) out.add(INLINE[node.name]);
  return out;
}

function create(view: EditorView): TooltipView {
  const dom = el("div", "wn-pop wn-toolbar");
  dom.setAttribute("role", "toolbar");
  const buttons = new Map<string, HTMLButtonElement>();
  for (const spec of BUTTONS) {
    if (!spec) {
      dom.append(el("i", "wn-sep"));
      continue;
    }
    const [command, Icon, title] = spec;
    const button = el("button", "wn-ib", icon(Icon, 16));
    button.type = "button";
    button.title = title;
    button.dataset.cmd = command;
    button.setAttribute("aria-label", title);
    // the selection must survive the click
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => runText(view, command));
    buttons.set(command, button);
    dom.append(button);
  }
  const press = (state: EditorState) => {
    const on = active(state);
    for (const [command, button] of buttons) button.setAttribute("aria-pressed", String(on.has(command)));
  };
  press(view.state);
  return { dom, offset: { x: 0, y: 8 }, update: (u) => press(u.state), destroy: () => leave(dom) };
}

const BLOCKS = new Set(["FencedCode", "CodeBlock", "MathBlock", "HTMLBlock"]);
const setDragging = StateEffect.define<boolean>();
const dragging = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setDragging)) value = e.value;
    return value;
  },
});

function tip(state: EditorState): Tooltip | null {
  const { main } = state.selection;
  if (main.empty || state.readOnly || state.field(dragging) || !hasFocus(state)) return null;
  if (!state.sliceDoc(main.from, main.to).trim()) return null;
  // formatting means nothing inside a block of code or math
  for (let node: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(main.from, 1); node; node = node.parent as typeof node)
    if (BLOCKS.has(node.name)) return null;
  return { pos: main.from, end: main.to, above: true, arrow: false, create };
}

const bar = StateField.define<Tooltip | null>({
  create: tip,
  update: (_, tr) => tip(tr.state),
  provide: (field) => showTooltip.from(field),
});

/** While the mouse drags a selection the toolbar waits. */
const watchMouse = ViewPlugin.define((view) => {
  const down = (event: PointerEvent) => {
    if (event.button === 0) view.dispatch({ effects: setDragging.of(true) });
  };
  const up = () => {
    if (view.state.field(dragging)) view.dispatch({ effects: setDragging.of(false) });
  };
  view.contentDOM.addEventListener("pointerdown", down);
  window.addEventListener("pointerup", up);
  return {
    destroy() {
      view.contentDOM.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    },
  };
});

export const toolbar = [dragging, bar, watchMouse];
