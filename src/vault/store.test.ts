import { describe, expect, it } from "vitest";
import {
  buildTree,
  countInFolder,
  descendantIds,
  emptyNote,
  folderName,
  notesInFolder,
  progressOf,
  searchNotes,
  toggleItem,
} from "./store";
import type { Folder, Note } from "./types";

const folders: Folder[] = [
  { id: "f1", name: "Work", parent: null, order: 0 },
  { id: "f2", name: "Cases", parent: "f1", order: 0 },
  { id: "f3", name: "Personal", parent: null, order: 1 },
];

const note = (over: Partial<Note>): Note => ({
  id: "n",
  folder: null,
  kind: "note",
  title: "",
  body: "",
  items: [],
  created: 0,
  updated: 0,
  ...over,
});

const notes: Note[] = [
  note({ id: "n1", folder: "f1", title: "Mendoza meeting", body: "15 business days" }),
  note({
    id: "n2",
    folder: "f2",
    title: "Closing",
    kind: "todo",
    items: [
      { id: "i1", text: "Sign the record", done: true },
      { id: "i2", text: "Confirm deposit", done: false },
    ],
  }),
  note({ id: "n3", folder: "f3", title: "Ideas", body: "buy coffee" }),
];

describe("searchNotes", () => {
  it("returns every note for an empty query", () => {
    expect(searchNotes(notes, "")).toHaveLength(3);
    expect(searchNotes(notes, "   ")).toHaveLength(3);
  });

  it("matches the title case-insensitively", () => {
    expect(searchNotes(notes, "MENDOZA").map((n) => n.id)).toEqual(["n1"]);
  });

  it("matches the markdown body", () => {
    expect(searchNotes(notes, "15 business").map((n) => n.id)).toEqual(["n1"]);
  });

  it("matches text inside todo items", () => {
    expect(searchNotes(notes, "record").map((n) => n.id)).toEqual(["n2"]);
  });

  it("returns nothing when there is no match", () => {
    expect(searchNotes(notes, "zzz")).toEqual([]);
  });
});

describe("buildTree", () => {
  it("nests children under their parent", () => {
    const tree = buildTree(folders);
    expect(tree.map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(tree[0].children.map((f) => f.id)).toEqual(["f2"]);
    expect(tree[1].children).toEqual([]);
  });

  it("respects order", () => {
    const tree = buildTree([
      { id: "b", name: "B", parent: null, order: 1 },
      { id: "a", name: "A", parent: null, order: 0 },
    ]);
    expect(tree.map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("promotes orphans to the root instead of losing them", () => {
    const tree = buildTree([{ id: "x", name: "X", parent: "ghost", order: 0 }]);
    expect(tree.map((f) => f.id)).toEqual(["x"]);
  });

  it("does not loop when a folder points at itself", () => {
    const tree = buildTree([{ id: "x", name: "X", parent: "x", order: 0 }]);
    expect(tree.map((f) => f.id)).toEqual(["x"]);
  });

  it("does not mutate the original list", () => {
    const original = [...folders];
    buildTree(folders);
    expect(folders).toEqual(original);
    expect(folders[0]).not.toHaveProperty("children");
  });
});

describe("descendantIds", () => {
  it("includes the root and all its descendants", () => {
    expect(descendantIds(folders, "f1").sort()).toEqual(["f1", "f2"]);
    expect(descendantIds(folders, "f3")).toEqual(["f3"]);
  });

  it("terminates even with a cycle", () => {
    const cyclic: Folder[] = [
      { id: "a", name: "A", parent: "b", order: 0 },
      { id: "b", name: "B", parent: "a", order: 0 },
    ];
    expect(descendantIds(cyclic, "a").sort()).toEqual(["a", "b"]);
  });
});

describe("notesInFolder", () => {
  it("returns everything when no folder is selected", () => {
    expect(notesInFolder(notes, folders, null)).toHaveLength(3);
  });

  it("includes notes from nested folders", () => {
    expect(
      notesInFolder(notes, folders, "f1")
        .map((n) => n.id)
        .sort(),
    ).toEqual(["n1", "n2"]);
  });

  it("returns only its own notes for a leaf", () => {
    expect(notesInFolder(notes, folders, "f3").map((n) => n.id)).toEqual(["n3"]);
  });

  it("excludes notes with no folder", () => {
    const loose = note({ id: "n4", folder: null });
    expect(notesInFolder([...notes, loose], folders, "f1").map((n) => n.id)).not.toContain(
      "n4",
    );
  });
});

describe("countInFolder", () => {
  it("counts its own notes and its descendants'", () => {
    expect(countInFolder(notes, folders, "f1")).toBe(2);
    expect(countInFolder(notes, folders, "f2")).toBe(1);
    expect(countInFolder(notes, folders, "f3")).toBe(1);
  });
});

describe("toggleItem", () => {
  it("flips only the targeted item", () => {
    const next = toggleItem(notes[1], "i2");
    expect(next.items[0].done).toBe(true);
    expect(next.items[1].done).toBe(true);
  });

  it("does not mutate the original note", () => {
    toggleItem(notes[1], "i1");
    expect(notes[1].items[0].done).toBe(true);
  });

  it("ignores an id that does not exist", () => {
    expect(toggleItem(notes[1], "nothing").items).toEqual(notes[1].items);
  });
});

describe("progressOf", () => {
  it("counts completed items", () => {
    expect(progressOf(notes[1])).toEqual({ done: 1, total: 2 });
  });

  it("reports zero for a plain note", () => {
    expect(progressOf(notes[0])).toEqual({ done: 0, total: 0 });
  });
});

describe("folderName", () => {
  it("resolves the name by id", () => {
    expect(folderName(folders, "f2")).toBe("Cases");
  });

  it("returns a label for loose notes", () => {
    expect(folderName(folders, null)).toBe("No folder");
    expect(folderName(folders, "ghost")).toBe("No folder");
  });
});

describe("emptyNote", () => {
  it("creates a todo with one row ready to type into", () => {
    const n = emptyNote("todo", "f1");
    expect(n.kind).toBe("todo");
    expect(n.items).toHaveLength(1);
    expect(n.items[0].text).toBe("");
    expect(n.folder).toBe("f1");
  });

  it("creates a note with no items", () => {
    expect(emptyNote("note", null).items).toEqual([]);
  });
});
