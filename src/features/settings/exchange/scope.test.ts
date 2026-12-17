import { exportChoices, notesAtHand } from "./scope";
import { byId, folder, note } from "./testing";

const folders = byId([folder("Projects"), folder("Atlas", "Projects"), folder("Reading")]);
const notes = byId([
  note("plan", { folder: "Atlas" }),
  note("copy", { folder: "Projects" }),
  note("list", { folder: "Reading" }),
  note("loose"),
  note("old", { folder: "Atlas", archived: true }),
  note("meeting", { template: true }),
  note("gone", { folder: "Atlas", deleted: 5 }),
]);
const ids = (list: { id: string }[]) => list.map((n) => n.id).sort();

describe("what an export holds", () => {
  it("takes every note but the trash for the whole vault", () => {
    const [vault] = exportChoices({ notes, folders, scope: { kind: "all" }, selected: [] });
    expect(vault.what).toBe("vault");
    expect(ids(vault.notes)).toEqual(["copy", "list", "loose", "meeting", "old", "plan"]);
    expect(vault.detail).toContain("6 notes");
  });

  it("takes what the notebook's board shows, the notebooks inside it included", () => {
    const [, notebook] = exportChoices({ notes, folders, scope: { kind: "folder", id: "Projects" }, selected: [] });
    expect(notebook.label).toBe("The notebook “Projects”");
    expect(ids(notebook.notes)).toEqual(["copy", "plan"]);
    expect(notebook.detail).toBe("2 notes");
  });

  it("has no notebook to take when the board shows something else", () => {
    for (const scope of [{ kind: "all" }, { kind: "tag", tag: "x" }, { kind: "trash" }] as const) {
      const [, notebook] = exportChoices({ notes, folders, scope, selected: [] });
      expect(notebook.notes).toEqual([]);
      expect(notebook.detail).toMatch(/No notebook is on screen/);
    }
  });

  it("takes the selected notes as they are, in the order they were picked", () => {
    const [, , selected] = exportChoices({ notes, folders, scope: { kind: "all" }, selected: ["list", "plan", "no such note"] });
    expect(selected.notes.map((n) => n.id)).toEqual(["list", "plan"]);
    expect(selected.detail).toBe("2 notes");
    expect(exportChoices({ notes, folders, scope: { kind: "all" }, selected: [] })[2].detail).toMatch(/No note is selected/);
  });

  it("says one note as one", () => {
    expect(exportChoices({ notes, folders, scope: { kind: "folder", id: "Reading" }, selected: ["plan"] }).map((c) => c.detail).slice(1)).toEqual([
      "1 note",
      "1 note",
    ]);
  });

  it("says an empty vault and an empty notebook", () => {
    const [vault, notebook] = exportChoices({ notes: {}, folders, scope: { kind: "folder", id: "Reading" }, selected: [] });
    expect(vault.detail).toBe("The vault has no notes yet.");
    expect(notebook.detail).toBe("This notebook has no notes.");
  });
});

describe("the notes at hand", () => {
  it("are the selected ones, else the open one, else none", () => {
    expect(ids(notesAtHand({ notes, selected: ["plan", "list"], active: "loose" }))).toEqual(["list", "plan"]);
    expect(ids(notesAtHand({ notes, selected: [], active: "loose" }))).toEqual(["loose"]);
    expect(notesAtHand({ notes, selected: [], active: null })).toEqual([]);
    expect(notesAtHand({ notes, selected: ["no such note"], active: "no such note" })).toEqual([]);
  });
});
