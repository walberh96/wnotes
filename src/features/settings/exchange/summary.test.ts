import { convert } from "../../exchange/import";
import type { Converted } from "../../exchange/shared";
import { landing, summarize, tally } from "./summary";
import { folder, note } from "./testing";

const converted = (over: Partial<Converted>): Converted => ({ folders: [], notes: [], skipped: [], ...over });

describe("what an import brings", () => {
  it("counts notes and notebooks and names the first notes", () => {
    const notes = Array.from({ length: 9 }, (_, i) => note(`n${i}`, { title: `Note ${i}` }));
    const s = summarize(converted({ notes, folders: [folder("A"), folder("B", "A")] }));
    expect(s.notes).toBe(9);
    expect(s.notebooks).toBe(2);
    expect(s.titles).toEqual(["Note 0", "Note 1", "Note 2", "Note 3", "Note 4", "Note 5"]);
    expect(s.more).toBe(3);
  });

  it("has nothing more to count when every title is shown", () => {
    const s = summarize(converted({ notes: [note("a", { title: "  " }), note("b")] }));
    expect(s.titles).toEqual(["Untitled", "b"]);
    expect(s.more).toBe(0);
  });

  it("keeps everything that was left out, with its reason", () => {
    const skipped = [{ path: ".obsidian", why: "A hidden folder: not imported (3 files)" }];
    expect(summarize(converted({ skipped })).skipped).toEqual(skipped);
  });

  it("says the tally as a sentence does", () => {
    expect(tally({ notes: 2, notebooks: 1 })).toBe("2 notes and 1 notebook");
    expect(tally({ notes: 1, notebooks: 0 })).toBe("1 note");
    expect(tally({ notes: 0, notebooks: 3 })).toBe("0 notes and 3 notebooks");
  });

  it("goes to the one notebook all of it is under, else to all the notes", () => {
    const top = folder("Imported");
    expect(landing(converted({ folders: [top, folder("Inner", "Imported")], notes: [note("a", { folder: "Inner" })] }))).toEqual({
      kind: "folder",
      id: "Imported",
    });
    expect(landing(converted({ folders: [top], notes: [note("a", { folder: "Imported" }), note("b")] }))).toEqual({ kind: "all" });
    expect(landing(converted({ folders: [top, folder("Other")], notes: [note("a", { folder: "Imported" })] }))).toEqual({ kind: "all" });
    expect(landing(converted({ notes: [note("a")] }))).toEqual({ kind: "all" });
  });

  it("reads what the converter gives for a real folder", () => {
    const out = convert(
      {
        kind: "markdown",
        files: [
          { path: "Trips/Lisbon.md", text: "# Lisbon\n\nBook the train." },
          { path: "Trips/Packing.md", text: "- [ ] Passport" },
          { path: "Trips/.obsidian/app.json", text: "{}" },
        ],
        assets: [],
      },
      1_000,
    );
    const s = summarize(out);
    expect(tally(s)).toBe("2 notes and 1 notebook");
    expect(s.titles).toEqual(["Lisbon", "Packing"]);
    expect(s.skipped).toEqual([{ path: "Trips/.obsidian", why: "A hidden folder: not imported (1 file)" }]);
    expect(landing(out)).toEqual({ kind: "folder", id: out.folders[0].id });
  });
});
