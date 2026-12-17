import type { Folder, Note } from "../../core/types";
import {
  columns,
  dropMove,
  dropState,
  entriesOf,
  filter,
  groups,
  nextState,
  noteEntries,
  sections,
  sign,
  stepState,
  tagsOf,
  tree,
  type Entry,
} from "./model";

const NOW = new Date("2026-12-17T10:00:00").getTime();

const note = (id: string, body: string, over: Partial<Note> = {}): Note => ({
  id,
  folder: null,
  title: id,
  body,
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: 0,
  updated: 0,
  deleted: null,
  ...over,
});
const folder = (id: string, parent: string | null, color: Folder["color"] = null): Folder => ({ id, name: id, parent, order: 0, icon: null, color });

const texts = (list: { entry: Entry }[] | Entry[]) => list.map((x) => ("entry" in x ? x.entry : x).task.text);
const find = (entries: Entry[], text: string) => entries.find((e) => e.task.text === text)!;

describe("entries", () => {
  it("gives a subtask its task, as moveTask cuts the item", () => {
    const e = noteEntries(note("n", "- [ ] a\n  - [ ] a1\n    - [x] a11\n  - [ ] a2\n\n  - [ ] loose\n- [ ] b"), []);
    expect(e.map((x) => [x.task.text, x.parent?.task.text ?? null])).toEqual([
      ["a", null],
      ["a1", "a"],
      ["a11", "a1"],
      ["a2", "a"],
      ["loose", null], // a blank line ends the item
      ["b", null],
    ]);
  });

  it("keeps a task's key when it moves, changes state or gets a date", () => {
    const before = noteEntries(note("n", "- [ ] one\n- [ ] two\n- [ ] one"), []);
    const after = noteEntries(note("n", "- [ ] one\n- [x] one @due(2026-12-20)\n- [/] two"), []);
    expect(new Set(before.map((e) => e.key)).size).toBe(3);
    expect(after.map((e) => e.key).sort()).toEqual(before.map((e) => e.key).sort());
    expect(find(after, "two").key).toBe(find(before, "two").key);
  });

  it("leaves out trashed, archived and template notes, and carries the notebook's hue", () => {
    const folders = [folder("projects", null, "coral"), folder("atlas", "projects")];
    const e = entriesOf(
      [note("a", "- [ ] in", { folder: "atlas" }), note("b", "- [ ] gone", { deleted: 1 }), note("c", "- [ ] old", { archived: true }), note("d", "- [ ] t", { template: true })],
      folders,
    );
    expect(texts(e)).toEqual(["in"]);
    expect(e[0].note.hue).toBe("coral");
  });

  it("signs the same for the same tasks, whatever else the note says", () => {
    const a = entriesOf([note("n", "words\n- [ ] a\n  - [ ] b")], []);
    const b = entriesOf([note("n", "other words\n- [ ] a\n  - [ ] b")], []);
    const c = entriesOf([note("n", "words\n- [x] a\n  - [ ] b")], []);
    expect(sign(a)).toBe(sign(b));
    expect(sign(a)).not.toBe(sign(c));
  });

  it("knows whether moving done to the end would change the note", () => {
    expect(noteEntries(note("n", "- [x] a\n- [ ] b"), [])[0].note.sinks).toBe(true);
    expect(noteEntries(note("n", "- [ ] b\n- [x] a"), [])[0].note.sinks).toBe(false);
  });
});

describe("filter", () => {
  const folders = [folder("projects", null), folder("atlas", "projects"), folder("reading", null)];
  const all = entriesOf(
    [note("a", "- [ ] plan #release", { folder: "atlas" }), note("b", "- [ ] read", { folder: "reading" }), note("c", "#Release\n- [ ] loose")],
    folders,
  );

  it("keeps a notebook's notes, a tag's notes, or both", () => {
    expect(texts(filter(all, ["projects", "atlas"], null))).toEqual(["plan #release"]);
    expect(texts(filter(all, null, "release"))).toEqual(["plan #release", "loose"]);
    expect(texts(filter(all, ["reading"], "release"))).toEqual([]);
    expect(filter(all, null, null)).toHaveLength(3);
  });

  it("lists the tags of the notes that have tasks, each once", () => {
    expect(tagsOf(all)).toEqual(["release"]);
  });
});

describe("sections", () => {
  const body = [
    "- [ ] late @due(2026-12-10)",
    "- [ ] this morning @due(2026-12-17 09:00)",
    "- [ ] tonight @due(2026-12-17 22:00)",
    "- [ ] today @due(2026-12-17)",
    "- [ ] friday @due(2026-12-18)",
    "  - [ ] friday part",
    "  - [x] friday done part",
    "  - [ ] friday, but late @due(2026-12-01)",
    "- [ ] someday",
    "- [x] finished @due(2026-12-01)",
  ].join("\n");
  const entries = entriesOf([note("n", body)], []);
  const s = sections(entries, NOW);

  it("puts each task under its heading, by due date", () => {
    expect(texts(s.overdue)).toEqual(["friday, but late", "late", "this morning"]);
    expect(texts(s.today)).toEqual(["tonight", "today"]);
    expect(texts(s.upcoming)).toEqual(["friday", "friday part"]);
    expect(texts(s.none)).toEqual(["someday"]);
    expect(texts(s.done)).toEqual(["finished", "friday done part"]);
  });

  it("draws a subtask under its task only when the task is right above it", () => {
    expect(s.upcoming.map((r) => r.depth)).toEqual([0, 1]);
    expect(s.overdue.every((r) => r.depth === 0)).toBe(true);
  });

  it("orders by note where the dates are equal", () => {
    const two = entriesOf([note("b", "- [ ] b1\n- [ ] b2"), note("a", "- [ ] a1 @due(2026-12-30)\n- [ ] a2")], []);
    expect(texts(sections(two, NOW).none)).toEqual(["a2", "b1", "b2"]);
  });

  it("keeps a task where it was while it is held", () => {
    const done = entriesOf([note("n", body.replace("- [ ] someday", "- [x] someday"))], []);
    expect(texts(sections(done, NOW).done)).toContain("someday");
    const held = sections(done, NOW, (e) => (e.task.text === "someday" ? "todo" : e.task.state));
    expect(texts(held.none)).toEqual(["someday"]);
  });
});

describe("the board", () => {
  const entries = entriesOf(
    [note("b", "- [ ] b later @due(2026-12-25)\n- [/] b doing\n- [x] b done"), note("a", "- [ ] a soon @due(2026-12-18)\n- [ ] a undated\n  - [ ] a sub @due(2026-12-19)")],
    [],
  );

  it("has a column per state, by due date, then by note", () => {
    const c = columns(entries);
    expect(texts(c.todo)).toEqual(["a soon", "a sub", "b later", "a undated"]);
    expect(texts(c.doing)).toEqual(["b doing"]);
    expect(texts(c.done)).toEqual(["b done"]);
  });

  it("says what a drop on a column sets", () => {
    const card = find(entries, "b doing");
    expect(dropState(card, "done")).toBe("done");
    expect(dropState(card, "doing")).toBeNull();
    expect(dropState(card, null)).toBeNull();
  });

  it("steps a card to the column beside, and stops at the edges", () => {
    expect(stepState("todo", 1)).toBe("doing");
    expect(stepState("doing", 1)).toBe("done");
    expect(stepState("done", 1)).toBeNull();
    expect(stepState("todo", -1)).toBeNull();
    expect(stepState("done", -1)).toBe("doing");
  });
});

describe("by note", () => {
  const entries = entriesOf([note("zeta", "- [x] z"), note("alpha", "- [x] a\n  - [ ] a1\n- [ ] b\n  - [ ] b1\n- [x] c")], []);

  it("groups by note, by title, with what is done", () => {
    const g = groups(entries, true);
    expect(g.map((x) => [x.note.title, x.done, x.total])).toEqual([
      ["alpha", 2, 5],
      ["zeta", 1, 1],
    ]);
    expect(g[0].nodes.map((n) => [n.entry.task.text, texts(n.children)])).toEqual([
      ["a", ["a1"]],
      ["b", ["b1"]],
      ["c", []],
    ]);
  });

  it("without done, shows an open subtask of a done task at the root, and drops a finished note", () => {
    const g = groups(entries, false);
    expect(g.map((x) => x.note.title)).toEqual(["alpha"]);
    expect(texts(g[0].nodes)).toEqual(["a1", "b"]);
    expect(texts(tree(entries.filter((e) => e.task.state !== "done")))).toEqual(["a1", "b"]);
  });

  it("keeps a task that was just checked in sight while it is held", () => {
    const held = groups(entries, false, (e) => (e.task.text === "c" ? "todo" : e.task.state));
    expect(texts(held[0].nodes)).toEqual(["a1", "b", "c"]);
  });

  it("moves a task only among its siblings", () => {
    const [, a1, b, b1, c] = entries.filter((e) => e.note.title === "alpha");
    expect(dropMove(c, b)).toEqual({ note: "alpha", from: 4, to: 2 });
    expect(dropMove(b, c)).toEqual({ note: "alpha", from: 2, to: 4 });
    expect(dropMove(b, b)).toBeNull();
    expect(dropMove(a1, b1)).toBeNull(); // subtasks of different tasks
    expect(dropMove(a1, b)).toBeNull();
    expect(dropMove(b, find(entries, "z"))).toBeNull(); // another note
  });
});

describe("the box", () => {
  it("toggles to do and done on a click", () => {
    expect(nextState("todo", false)).toBe("done");
    expect(nextState("doing", false)).toBe("done");
    expect(nextState("done", false)).toBe("todo");
  });
  it("sets doing with Shift, and takes it off again", () => {
    expect(nextState("todo", true)).toBe("doing");
    expect(nextState("done", true)).toBe("doing");
    expect(nextState("doing", true)).toBe("todo");
  });
});
