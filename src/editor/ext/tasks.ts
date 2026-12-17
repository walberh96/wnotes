/** Tasks: `- [ ]`, `- [/]`, `- [x]` draw as a checkbox with three states, `@due(…)` as a date chip
 *  that opens a small date and time picker. */
import { syntaxTree } from "@codemirror/language";
import { type Range, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
  type TooltipView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { DUE_RE, TASK_RE, tasksOf, type TaskState } from "../../core/markdown";
import { taskChange } from "./commands";
import { type Due, dueLabel, dueState, type DueState, formatDue, isoDate, monthGrid, parseDue, parseTime, shiftDate } from "./due";
import { columns, el, revealer, stale } from "./host";
import { icon } from "./icons";

/** A checkbox was clicked on this line: its tick and its strike animate once. */
const ticked = StateEffect.define<number>();
/** How long a line keeps the class that animates it. */
const TICK_MS = 700;
const ARIA: Record<TaskState, string> = { todo: "false", doing: "mixed", done: "true" };

class Checkbox extends WidgetType {
  constructor(readonly state: TaskState) {
    super();
  }
  eq(other: Checkbox) {
    return other.state === this.state;
  }
  toDOM(view: EditorView) {
    const box = el("span", `wn-check wn-check-${this.state}`);
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", ARIA[this.state]);
    box.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.6 7.4l2.9 2.9 5.9-6.4"/></svg>';
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (view.state.readOnly) return;
      const line = view.state.doc.lineAt(view.posAtDOM(box));
      // click: done and back; Shift+click: doing
      const change = taskChange(line, event.shiftKey ? "doing" : null);
      if (change) view.dispatch({ changes: change, effects: ticked.of(line.from), userEvent: "input.task" });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class DueChip extends WidgetType {
  constructor(
    readonly label: string,
    readonly state: DueState,
  ) {
    super();
  }
  eq(other: DueChip) {
    return other.label === this.label && other.state === this.state;
  }
  toDOM(view: EditorView) {
    const chip = el("span", `wn-due wn-due-${this.state}`, icon(Calendar, 12), this.label);
    chip.setAttribute("role", "button");
    chip.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (!view.state.readOnly) view.dispatch({ effects: openPicker.of(view.posAtDOM(chip)) });
    });
    return chip;
  }
  ignoreEvent() {
    return true;
  }
}

function build(view: EditorView, just: Map<number, number>): DecorationSet {
  const { state } = view;
  const reveal = revealer(state);
  const tree = syntaxTree(state);
  const now = new Date();
  const out: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      const m = TASK_RE.exec(line.text);
      const task = m && tasksOf(line.text)[0];
      const markFrom = line.from + (m?.[1].length ?? 0);
      // the parser has the last word: a task inside a code block is text
      if (!m || !task || tree.resolveInner(markFrom, 1).name !== "ListMark") continue;
      const boxFrom = line.from + line.text.indexOf("[", m[1].length);
      const boxTo = boxFrom + 3;
      const textFrom = line.to - m[3].length;
      const number = /^\d+[.)]/.exec(line.text.slice(m[1].length))?.[0].length ?? 0;
      // a bullet's dash goes with the box; a number stays
      const from = number ? boxFrom : markFrom;
      let pad = columns(m[1]) + (textFrom - markFrom);
      if (reveal(from, boxTo)) out.push(Decoration.mark({ class: "wn-mark" }).range(from, boxTo));
      else {
        out.push(Decoration.replace({ widget: new Checkbox(task.state) }).range(from, boxTo));
        // the box is as wide as the three characters of `[ ]`
        pad -= from === markFrom ? boxFrom - markFrom : 0;
      }
      if (number) out.push(Decoration.mark({ class: "wn-num" }).range(markFrom, markFrom + number));
      out.push(Decoration.mark({ class: "wn-pre" }).range(line.from, textFrom));
      const cls = `wn-li wn-task wn-task-${task.state}${Date.now() - (just.get(line.from) ?? 0) < TICK_MS ? " wn-just" : ""}`;
      out.push(Decoration.line({ attributes: { class: cls, style: `--wn-pad:${pad}` } }).range(line.from));
      if (textFrom < line.to) out.push(Decoration.mark({ class: "wn-task-text" }).range(textFrom, line.to));

      const mark = DUE_RE.exec(m[3]);
      const due = mark && parseDue(mark[0]);
      if (!mark || !due) continue;
      const dueFrom = textFrom + mark.index;
      const dueTo = dueFrom + mark[0].length;
      if (reveal(dueFrom, dueTo)) out.push(Decoration.mark({ class: "wn-mark" }).range(dueFrom, dueTo));
      else {
        const chip = new DueChip(dueLabel(due, now), dueState(due, task.state === "done", now));
        out.push(Decoration.replace({ widget: chip }).range(dueFrom, dueTo));
      }
    }
  }
  return Decoration.set(out, true);
}

const decorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    /** Line starts whose checkbox was just clicked, with when. */
    just = new Map<number, number>();
    constructor(view: EditorView) {
      this.decorations = build(view, this.just);
    }
    update(u: ViewUpdate) {
      // an entry that grew old goes at the next redraw, never by a redraw of its own: redrawing a
      // line under the pointer would swallow the click that is landing on it
      const next = new Map<number, number>();
      for (const [pos, at] of this.just) if (Date.now() - at < TICK_MS) next.set(u.changes.mapPos(pos), at);
      let ticks = false;
      for (const tr of u.transactions)
        for (const e of tr.effects)
          if (e.is(ticked)) {
            next.set(e.value, Date.now());
            ticks = true;
          }
      this.just = next;
      if (ticks || stale(u)) this.decorations = build(u.view, this.just);
    }
  },
  { decorations: (v) => v.decorations },
);

/* ── the date picker ─────────────────────────────────────────────────────── */

/** Where the picker is open (a position on the task's line), or null. */
const openPicker = StateEffect.define<number | null>();

const picker = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(openPicker)) return e.value;
    // anything else the person does closes it
    return value == null || tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) =>
    showTooltip.from(field, (pos): Tooltip | null => (pos == null ? null : { pos, above: false, arrow: false, create: createPicker })),
});

function weekStart(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?(): { firstDay: number } };
    return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
}

function createPicker(view: EditorView): TooltipView {
  const dom = el("div", "wn-pop wn-date");
  const first = weekStart();
  const today = isoDate(new Date());
  /** The due mark on the picker's line, as it is now. */
  const mark = () => {
    const pos = view.state.field(picker);
    if (pos == null) return null;
    const line = view.state.doc.lineAt(pos);
    const m = DUE_RE.exec(line.text);
    const due = m && parseDue(m[0]);
    return m && due ? { due, from: line.from + m.index, to: line.from + m.index + m[0].length } : null;
  };
  const start = mark()?.due.date ?? today;
  let year = +start.slice(0, 4);
  let month = +start.slice(5, 7) - 1;

  /** Rewrites the mark; null takes it off the task. */
  const commit = (due: Due | null, keepOpen: boolean) => {
    const at = mark();
    if (!at) return view.dispatch({ effects: openPicker.of(null) });
    const from = due || view.state.sliceDoc(at.from - 1, at.from) !== " " ? at.from : at.from - 1;
    view.dispatch({
      changes: { from, to: at.to, insert: due ? formatDue(due) : "" },
      effects: openPicker.of(keepOpen ? from : null),
      userEvent: "input.due",
    });
    if (keepOpen) draw();
    else view.focus();
  };
  /** A button that leaves the focus where it is. */
  const button = (cls: string, label: Node | string, title: string, act: () => void) => {
    const b = el("button", cls, label);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("mousedown", (event) => event.preventDefault());
    b.addEventListener("click", act);
    return b;
  };
  const turn = (by: number) => {
    month += by;
    year += Math.floor(month / 12);
    month = ((month % 12) + 12) % 12;
    draw();
  };

  const time = el("input", "wn-time");
  time.placeholder = "Add a time";
  time.setAttribute("aria-label", "Time");
  time.inputMode = "numeric";
  const setTime = (keepOpen: boolean) => {
    const at = mark();
    const value = time.value.trim() ? parseTime(time.value) : null;
    time.classList.toggle("wn-bad", !!time.value.trim() && !value);
    if (at && !(time.value.trim() && !value)) commit({ date: at.due.date, time: value }, keepOpen);
  };
  time.addEventListener("change", () => setTime(true));
  time.addEventListener("keydown", (event) => {
    if (event.key === "Enter") setTime(false);
    if (event.key === "Escape") {
      view.dispatch({ effects: openPicker.of(null) });
      view.focus();
    }
    event.stopPropagation();
  });

  function draw() {
    const due = mark()?.due;
    const name = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(year, month, 1));
    const head = el(
      "div",
      "wn-date-head",
      el("span", "wn-date-month", name),
      button("wn-ib", icon(ChevronLeft, 15), "Previous month", () => turn(-1)),
      button("wn-ib", icon(ChevronRight, 15), "Next month", () => turn(1)),
    );
    const grid = el("div", "wn-date-grid");
    for (let d = 0; d < 7; d++) grid.append(el("span", "wn-dow", "SMTWTFS"[(first + d) % 7]));
    const inMonth = `${year}-${String(month + 1).padStart(2, "0")}`;
    for (const week of monthGrid(year, month, first))
      for (const date of week) {
        const cls = `wn-day${date.startsWith(inMonth) ? "" : " wn-out"}${date === today ? " wn-today" : ""}${date === due?.date ? " wn-on" : ""}`;
        const cell = button(cls, String(+date.slice(8)), date, () => commit({ date, time: due?.time ?? null }, false));
        cell.dataset.date = date;
        grid.append(cell);
      }
    const quick = (label: string, date: string) => button("wn-chip", label, date, () => commit({ date, time: due?.time ?? null }, false));
    if (document.activeElement !== time) time.value = due?.time ?? "";
    dom.replaceChildren(
      head,
      grid,
      el("div", "wn-date-row", quick("Today", today), quick("Tomorrow", shiftDate(today, 1)), quick("In a week", shiftDate(today, 7))),
      el("div", "wn-date-row", time, button("wn-chip wn-clear", "Clear", "Remove the due date", () => commit(null, false))),
    );
  }
  draw();
  let shownLine = view.state.doc.lineAt(view.state.field(picker) ?? 0).number;

  const outside = (event: MouseEvent) => {
    if (!dom.contains(event.target as Node) && !(event.target as HTMLElement).closest?.(".wn-due")) view.dispatch({ effects: openPicker.of(null) });
  };
  document.addEventListener("mousedown", outside, true);
  return {
    dom,
    offset: { x: 0, y: 6 },
    // the same picker serves the next chip that is clicked
    update(u) {
      const pos = u.state.field(picker);
      if (pos == null || pos === u.startState.field(picker)) return;
      const line = u.state.doc.lineAt(pos).number;
      const date = mark()?.due.date;
      if (line !== shownLine && date) [year, month] = [+date.slice(0, 4), +date.slice(5, 7) - 1];
      shownLine = line;
      draw();
    },
    destroy: () => document.removeEventListener("mousedown", outside, true),
  };
}

const closeOnEscape = keymap.of([
  {
    key: "Escape",
    run(view) {
      if (view.state.field(picker) == null) return false;
      view.dispatch({ effects: openPicker.of(null) });
      return true;
    },
  },
]);

export const tasks = [decorations, picker, closeOnEscape];
