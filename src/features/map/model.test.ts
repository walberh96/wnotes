import { graphOf } from "../../core/select";
import type { Folder, Note } from "../../core/types";
import { NONE } from "./focus";
import { around, modelOf, notebooksOf, radiusOf, signature } from "./model";

const folder = (id: string, color: Folder["color"], parent: string | null = null, order = 0): Folder => ({
  id,
  name: id.toUpperCase(),
  parent,
  order,
  icon: null,
  color,
});
const note = (id: string, title: string, body: string, over: Partial<Note> = {}): Note => ({
  id,
  folder: null,
  title,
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

const folders = [folder("work", "coral", null, 0), folder("atlas", null, "work"), folder("plain", null, null, 1)];
const notes = [
  note("1", "Hub", "[[Leaf]] [[Other]] [[Far]]", { folder: "atlas" }),
  note("2", "Leaf", "", { folder: "work" }),
  note("3", "Other", "[[Leaf]]", { folder: "plain" }),
  note("4", "Far", "[[Away]]", { color: "mint" }),
  note("5", "Away", "", { folder: "gone" }),
  note("6", "  ", ""),
];
const byId = Object.fromEntries(notes.map((n) => [n.id, n]));
const model = modelOf(graphOf(notes), byId, folders);
const node = (id: string) => model.nodes.find((n) => n.id === id)!;

describe("the map's model", () => {
  it("gives each note the hue it shows: its own, its notebook's, a parent's, or none", () => {
    expect(node("4").hue).toBe("mint");
    expect(node("2").hue).toBe("coral");
    expect(node("1").hue).toBe("coral");
    expect(node("3").hue).toBeNull();
  });

  it("names a note without a title and forgets a folder that is gone", () => {
    expect(node("6").title).toBe("Untitled");
    expect(node("5").folder).toBeNull();
  });

  it("counts the notes each one is linked with", () => {
    expect(node("1").links).toBe(3);
    expect(node("6").links).toBe(0);
    expect([...model.near.get("2")!].sort()).toEqual(["1", "3"]);
  });

  it("draws a note larger the more links it has, up to a limit", () => {
    expect(radiusOf(0)).toBe(4);
    expect(radiusOf(4)).toBeGreaterThan(radiusOf(1));
    expect(radiusOf(10_000)).toBe(18);
  });

  it("lists the notebooks that hold notes, in the navigator's order, with the hue their notes show", () => {
    expect(notebooksOf(model.nodes, folders)).toEqual([
      { key: "work", name: "WORK", hue: "coral", count: 1 },
      { key: "atlas", name: "ATLAS", hue: "coral", count: 1 },
      { key: "plain", name: "PLAIN", hue: null, count: 1 },
      { key: NONE, name: "No notebook", hue: null, count: 3 },
    ]);
  });
});

describe("the map around one note", () => {
  it("keeps the note, what it links to, what links to it, and the links among them", () => {
    const local = around(graphOf(notes), "2");
    expect(local.nodes.map((n) => n.id).sort()).toEqual(["1", "2", "3"]);
    expect(local.edges).toHaveLength(3);
    // Hub has three links in the vault and two in this map
    expect(local.nodes.find((n) => n.id === "1")!.links).toBe(2);
  });

  it("is the note alone when nothing links it", () => {
    expect(around(graphOf(notes), "6")).toEqual({ nodes: [{ id: "6", title: "  ", folder: null, links: 0 }], edges: [] });
  });
});

describe("the signature", () => {
  it("stays the same while prose is typed and changes with a link, a title or a notebook", () => {
    const before = signature(notes);
    expect(signature(notes.map((n) => (n.id === "2" ? { ...n, body: "some prose" } : n)))).toBe(before);
    expect(signature(notes.map((n) => (n.id === "2" ? { ...n, body: "[[Hub]]" } : n)))).not.toBe(before);
    expect(signature(notes.map((n) => (n.id === "2" ? { ...n, title: "Leaves" } : n)))).not.toBe(before);
    expect(signature(notes.map((n) => (n.id === "2" ? { ...n, folder: "plain" } : n)))).not.toBe(before);
  });

  it("leaves out what the map leaves out", () => {
    expect(signature([...notes, note("7", "Trashed", "[[Hub]]", { deleted: 1 })])).toBe(signature(notes));
  });
});
