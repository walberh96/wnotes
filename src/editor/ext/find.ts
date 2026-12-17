/** Find and replace inside the note: the panel of @codemirror/search, drawn to the design, with
 *  the count of matches. */
import {
  closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, SearchQuery, setSearchQuery,
} from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { type EditorView, type KeyBinding, keymap, type Panel } from "@codemirror/view";
import { ArrowDown, ArrowUp, CaseSensitive, ChevronRight, type LucideIcon, Regex, WholeWord, X } from "lucide-react";
import { el } from "./host";
import { icon } from "./icons";

/** Counting stops here: a longer list is shown as "9999+". */
const MOST = 9999;

/** How many matches the query has, and which one the selection is on (0 for none). */
export function countMatches(state: EditorState): { total: number; current: number } {
  const query = getSearchQuery(state);
  let total = 0;
  let current = 0;
  if (!query.search || !query.valid) return { total, current };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  for (let step = cursor.next(); !step.done && total < MOST; step = cursor.next()) {
    total++;
    if (step.value.from === from && step.value.to === to) current = total;
  }
  return { total, current };
}

function createPanel(view: EditorView): Panel {
  const input = (label: string, main: boolean) => {
    const field = el("input", "wn-find-input");
    field.placeholder = label;
    field.setAttribute("aria-label", label);
    field.spellcheck = false;
    if (main) field.setAttribute("main-field", "true");
    return field;
  };
  const button = (cls: string, content: Node | string, title: string, act: () => void) => {
    const b = el("button", cls, content);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", act);
    return b;
  };
  const flags = { caseSensitive: false, regexp: false, wholeWord: false };
  const find = input("Find", true);
  const replace = input("Replace with", false);
  const count = el("span", "wn-find-count");
  count.setAttribute("aria-live", "polite");

  const commit = () => {
    const query = new SearchQuery({ search: find.value, replace: replace.value, ...flags });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  };
  const flag = (key: keyof typeof flags, Icon: LucideIcon, title: string) => {
    const b = button("wn-ib", icon(Icon, 15), title, () => {
      flags[key] = !flags[key];
      b.setAttribute("aria-pressed", String(flags[key]));
      commit();
    });
    b.dataset.flag = key;
    b.setAttribute("aria-pressed", "false");
    return b;
  };
  const toggles = [flag("caseSensitive", CaseSensitive, "Match case"), flag("wholeWord", WholeWord, "Whole word"), flag("regexp", Regex, "Regular expression")];
  const dom = el(
    "div",
    "wn-find",
    el(
      "div",
      "wn-find-row",
      button("wn-ib wn-find-more", icon(ChevronRight, 15), "Replace", () => dom.classList.toggle("wn-find-replace")),
      find,
      count,
      ...toggles,
      button("wn-ib", icon(ArrowUp, 15), "Previous match (Shift+Enter)", () => findPrevious(view)),
      button("wn-ib", icon(ArrowDown, 15), "Next match (Enter)", () => findNext(view)),
      button("wn-ib", icon(X, 15), "Close (Esc)", () => closeSearchPanel(view)),
    ),
    el(
      "div",
      "wn-find-row wn-find-repl",
      replace,
      button("wn-chip", "Replace", "Replace this match (Enter)", () => replaceNext(view)),
      button("wn-chip", "Replace all", "Replace every match", () => replaceAll(view)),
    ),
  );
  dom.setAttribute("role", "search");

  find.addEventListener("input", commit);
  replace.addEventListener("input", commit);
  dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSearchPanel(view);
    else if (event.key === "Enter" && event.target === find) (event.shiftKey ? findPrevious : findNext)(view);
    else if (event.key === "Enter" && event.target === replace) (event.metaKey || event.ctrlKey ? replaceAll : replaceNext)(view);
    else return;
    event.preventDefault();
  });

  const draw = (state: EditorState) => {
    const query = getSearchQuery(state);
    // the query may come from outside: the selection, when the panel opens
    if (document.activeElement !== find && find.value !== query.search) find.value = query.search;
    if (document.activeElement !== replace && replace.value !== query.replace) replace.value = query.replace;
    const { total, current } = countMatches(state);
    count.textContent = !query.search ? "" : !query.valid ? "Not valid" : !total ? "No matches" : `${current || "–"} of ${total >= MOST ? `${MOST}+` : total}`;
    dom.classList.toggle("wn-find-none", !!query.search && !total);
  };
  draw(view.state);
  return {
    dom,
    top: true,
    mount() {
      find.focus();
      find.select();
    },
    update: (u) => {
      if (u.docChanged || u.selectionSet || getSearchQuery(u.startState) !== getSearchQuery(u.state)) draw(u.state);
    },
  };
}

export function openFind(view: EditorView): boolean {
  return openSearchPanel(view);
}

/** Opens the panel with its replace row, the caret in the "replace with" field. */
export function openReplace(view: EditorView): boolean {
  openSearchPanel(view);
  const panel = view.dom.querySelector(".wn-find");
  panel?.classList.add("wn-find-replace");
  panel?.querySelector<HTMLInputElement>(".wn-find-repl input")?.focus();
  return true;
}

const keys: KeyBinding[] = [
  { key: "Mod-f", run: openFind, scope: "editor search-panel" },
  { key: "Mod-Alt-f", run: openReplace, scope: "editor search-panel" },
  { key: "Mod-g", run: findNext, shift: findPrevious, scope: "editor search-panel", preventDefault: true },
  { key: "Escape", run: closeSearchPanel, scope: "editor search-panel" },
];

export const find = [search({ top: true, createPanel }), keymap.of(keys)];
