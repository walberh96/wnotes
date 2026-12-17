import { describe, expect, it } from "vitest";
import {
  allTasks,
  backlinksOf,
  buildTree,
  countByFolder,
  dailyNote,
  dueBucket,
  findByTitle,
  folderPath,
  graphOf,
  hueOf,
  inScope,
  sortNotes,
  tagCounts,
} from "./select";
import type { Folder, Note } from "./types";

let seq = 0;
const note = (over: Partial<Note> = {}): Note => ({
  id: `n${++seq}`,
  folder: null,
  title: `Note ${seq}`,
  body: "",
  icon: null,
  color: null,
  pinned: false,
  archived: false,
  template: false,
  daily: null,
  created: seq,
  updated: seq,
  deleted: null,
  ...over,
});
const folder = (id: string, parent: string | null = null, over: Partial<Folder> = {}): Folder => ({
  id,
  name: id,
  parent,
  order: 0,
  icon: null,
  color: null,
  ...over,
});

const folders = [folder("work", null, { color: "coral" }), folder("atlas", "work"), folder("home", null, { order: 1 })];

describe("scopes", () => {
  const inAtlas = note({ folder: "atlas", body: "#Release notes" });
  const trashed = note({ folder: "atlas", deleted: 5 });
  const archived = note({ archived: true });
  const template = note({ template: true });
  const pinned = note({ pinned: true, daily: "2026-12-17" });

  it("all means living notes: no trash, archive or templates", () => {
    const all = [inAtlas, trashed, archived, template, pinned].filter((n) => inScope(n, { kind: "all" }, folders));
    expect(all).toEqual([inAtlas, pinned]);
  });

  it("a folder holds its own notes and its subfolders'", () => {
    expect(inScope(inAtlas, { kind: "folder", id: "work" }, folders)).toBe(true);
    expect(inScope(inAtlas, { kind: "folder", id: "home" }, folders)).toBe(false);
    expect(inScope(trashed, { kind: "folder", id: "atlas" }, folders)).toBe(false);
  });

  it("the other scopes each pick their own", () => {
    expect(inScope(inAtlas, { kind: "tag", tag: "release" }, folders)).toBe(true);
    expect(inScope(trashed, { kind: "trash" }, folders)).toBe(true);
    expect(inScope(archived, { kind: "archive" }, folders)).toBe(true);
    expect(inScope(template, { kind: "templates" }, folders)).toBe(true);
    expect(inScope(pinned, { kind: "pinned" }, folders)).toBe(true);
    expect(inScope(pinned, { kind: "daily" }, folders)).toBe(true);
  });
});

describe("order", () => {
  it("puts pinned first, then sorts as asked", () => {
    const a = note({ title: "b", updated: 1, created: 9 });
    const b = note({ title: "A", updated: 5, created: 1 });
    const c = note({ title: "c", updated: 3, created: 5, pinned: true });
    expect(sortNotes([a, b, c], "updated")).toEqual([c, b, a]);
    expect(sortNotes([a, b, c], "created")).toEqual([c, a, b]);
    expect(sortNotes([a, b, c], "title")).toEqual([c, b, a]);
    expect(sortNotes([a, b, c], "manual", [a.id, b.id])).toEqual([c, a, b]);
  });
});

describe("folders", () => {
  it("builds the tree by order, and promotes an orphan to the root", () => {
    const tree = buildTree([...folders, folder("lost", "gone", { order: 2 })]);
    expect(tree.map((n) => n.id)).toEqual(["work", "home", "lost"]);
    expect(tree[0].children.map((n) => n.id)).toEqual(["atlas"]);
  });

  it("names a folder's path and counts notes through subfolders", () => {
    expect(folderPath(folders, "atlas")).toEqual(["work", "atlas"]);
    const counts = countByFolder([note({ folder: "atlas" }), note({ folder: "work" }), note({ folder: "atlas", deleted: 1 })], folders);
    expect(counts.get("work")).toBe(2);
    expect(counts.get("atlas")).toBe(1);
    expect(counts.get("home")).toBe(0);
  });

  it("gives a note its own hue, else its nearest folder's", () => {
    expect(hueOf(note({ folder: "atlas" }), folders)).toBe("coral");
    expect(hueOf(note({ folder: "atlas", color: "sky" }), folders)).toBe("sky");
    expect(hueOf(note({ folder: "home" }), folders)).toBeNull();
  });
});

describe("tags, links, tasks", () => {
  const plan = note({ title: "Plan", body: "#release see [[Runbook]]\n- [ ] ship @due(2026-12-18)\n- [x] freeze" });
  const runbook = note({ title: "Runbook", body: "#Release back to [[plan]] and [[Nowhere]]" });
  const old = note({ title: "Runbook", body: "[[Plan]]", deleted: 9, updated: 99 });
  const all = [plan, runbook, old];

  it("counts each tag once per note, whatever its case", () => {
    expect(tagCounts(all)).toEqual([["release", 2]]);
  });

  it("resolves a link by title and lists who links back, ignoring the trash", () => {
    expect(findByTitle(all, "runbook")).toBe(runbook);
    expect(backlinksOf(all, plan)).toEqual([runbook]);
    expect(backlinksOf(all, runbook)).toEqual([plan]);
  });

  it("gathers the tasks of living notes", () => {
    expect(allTasks(all).map((t) => [t.note.id, t.task.text, t.task.state])).toEqual([
      [plan.id, "ship", "todo"],
      [plan.id, "freeze", "done"],
    ]);
  });

  it("draws each pair of linked notes once", () => {
    const g = graphOf(all);
    expect(g.edges).toHaveLength(1);
    expect(g.nodes.map((n) => n.links)).toEqual([1, 1]);
  });
});

describe("days", () => {
  it("sorts a due date into its bucket", () => {
    const now = new Date("2026-12-17T10:00:00").getTime();
    expect(dueBucket(null, now)).toBe("none");
    expect(dueBucket("2026-12-16", now)).toBe("overdue");
    expect(dueBucket("2026-12-17 09:00", now)).toBe("overdue");
    expect(dueBucket("2026-12-17", now)).toBe("today");
    expect(dueBucket("2026-12-17 18:00", now)).toBe("today");
    expect(dueBucket("2026-12-18", now)).toBe("upcoming");
  });

  it("finds a day's note unless it is in the trash", () => {
    const today = note({ daily: "2026-12-17" });
    expect(dailyNote([today, note({ daily: "2026-12-16", deleted: 1 })], "2026-12-17")).toBe(today);
    expect(dailyNote([today], "2026-12-16")).toBeNull();
  });
});
