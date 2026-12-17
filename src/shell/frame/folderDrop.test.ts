import type { Folder } from "../../core/types";
import { dropZone, folderDrop } from "./folderDrop";

const f = (id: string, parent: string | null, order: number): Folder => ({ id, name: id, parent, order, icon: null, color: null });
// projects (atlas, website), meetings, reading
const tree = [f("projects", null, 0), f("atlas", "projects", 0), f("website", "projects", 1), f("meetings", null, 1), f("reading", null, 2)];

describe("dropping a notebook", () => {
  it("reads the zone from where the pointer is on the row", () => {
    expect(dropZone(102, 100, 32)).toBe("before");
    expect(dropZone(116, 100, 32)).toBe("inside");
    expect(dropZone(130, 100, 32)).toBe("after");
  });

  it("reorders among its siblings", () => {
    // reading before projects: first of the root
    expect(folderDrop(tree, "reading", "projects", "before")).toEqual({ parent: null, index: 0 });
    // projects after reading: last of the root, counted without projects itself
    expect(folderDrop(tree, "projects", "reading", "after")).toEqual({ parent: null, index: 2 });
    expect(folderDrop(tree, "projects", "meetings", "after")).toEqual({ parent: null, index: 1 });
    expect(folderDrop(tree, "website", "atlas", "before")).toEqual({ parent: "projects", index: 0 });
  });

  it("puts a notebook inside another, after the ones already there", () => {
    expect(folderDrop(tree, "reading", "projects", "inside")).toEqual({ parent: "projects", index: 2 });
    expect(folderDrop(tree, "atlas", "meetings", "inside")).toEqual({ parent: "meetings", index: 0 });
  });

  it("takes a notebook out to the level of the row it is dropped beside", () => {
    expect(folderDrop(tree, "atlas", "meetings", "before")).toEqual({ parent: null, index: 1 });
  });

  it("refuses a drop onto itself or into its own notebooks", () => {
    expect(folderDrop(tree, "projects", "projects", "inside")).toBeNull();
    expect(folderDrop(tree, "projects", "atlas", "inside")).toBeNull();
    expect(folderDrop(tree, "projects", "atlas", "after")).toBeNull();
    expect(folderDrop(tree, "projects", "nowhere", "inside")).toBeNull();
  });
});
